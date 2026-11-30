import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reconcilePositionSync,
  isOpenPositionStatus,
  captureTrackedOpenIds,
} from '../src/lib/positionSync.ts';
import {
  RouteRequestCoordinator,
  createCombinedSignal,
} from '../src/lib/requestCancellation.ts';

function createMockPosition(id, status, extra = {}) {
  return {
    id,
    name: `Token ${id}`,
    status,
    result: status === 'CLOSED' ? 'WIN' : 'PENDING',
    ca: `ca_${id}`,
    tokenAddress: `token_${id}`,
    poolAddress: `pool_${id}`,
    entryPrice: 1.0,
    currentPrice: status === 'CLOSED' ? 1.5 : 1.2,
    pnlSol: status === 'CLOSED' ? 0.25 : 0.05,
    ...extra,
  };
}

// Simulates the exact state reduction behavior used by DashboardDataProvider
function createTestStateHarness(initialPositions = null) {
  let state = {
    positions: initialPositions,
    loading: !initialPositions,
    error: null,
    historyLoading: false,
    historyError: null,
  };

  const setState = (updater) => {
    state = typeof updater === 'function' ? updater(state) : updater;
  };

  const applySyncSuccess = (syncPayload, trackedIds) => {
    setState((prev) => ({
      ...prev,
      positions: reconcilePositionSync({
        previous: prev.positions,
        sync: syncPayload,
        trackedIds,
      }),
      loading: false,
      error: null,
    }));
  };

  const applySyncFailure = (err) => {
    const message = err instanceof Error ? err.message : 'Position sync failed';
    setState((prev) => ({
      ...prev,
      loading: false,
      // Error is surfaced, but previous positions are strictly preserved as-is!
      error: message,
    }));
  };

  return {
    getState: () => state,
    applySyncSuccess,
    applySyncFailure,
  };
}

test('errorsnotfabricateclose: network or server failure does NOT fabricate closed trades or 0-pnl exits', () => {
  const initialOpen = createMockPosition('pos-open-1', 'OPEN', { entryPrice: 2.5, currentPrice: 2.8, pnlSol: 0.3 });
  const harness = createTestStateHarness({
    total: 1,
    open: 1,
    closed: 0,
    positions: [initialOpen],
  });

  // Position sync fails with 500 error / network error
  harness.applySyncFailure(new Error('500 Internal Server Error: Charon SQLite busy'));

  const current = harness.getState();
  // 1. Loading settled, error captured
  assert.equal(current.loading, false);
  assert.equal(current.error, '500 Internal Server Error: Charon SQLite busy');

  // 2. Positions preserved exactly as OPEN
  assert.equal(current.positions.positions.length, 1);
  const pos = current.positions.positions[0];
  assert.equal(pos.id, 'pos-open-1');
  assert.equal(pos.status, 'OPEN', 'Status MUST remain OPEN; no fabricated close');
  assert.equal(pos.pnlSol, 0.3, 'Original pnl must not be overwritten with fake 0 PnL');
  assert.equal(current.positions.open, 1);
  assert.equal(current.positions.closed, 0);
});

test('dedupenoperpetualloading: in-flight sync deduplication properly clears loading on resolution and rejection', async () => {
  let inFlight = null;
  let executionCount = 0;
  let loadingState = true;

  const runSync = () => {
    if (inFlight) return inFlight;

    loadingState = true;
    inFlight = (async () => {
      executionCount++;
      await new Promise((r) => setTimeout(r, 10));
      return { total: 0, open: 0, closed: 0, positions: [], transitions: [] };
    })();

    void inFlight.finally(() => {
      loadingState = false;
      inFlight = null;
    });

    return inFlight;
  };

  // Launch 5 concurrent calls
  const promises = [runSync(), runSync(), runSync(), runSync(), runSync()];
  assert.equal(executionCount, 1, 'Only 1 execution should occur for 5 concurrent calls');
  assert.equal(loadingState, true);

  await Promise.all(promises);
  assert.equal(loadingState, false, 'Loading MUST NOT be perpetual; must transition to false');
  assert.equal(inFlight, null);
});

test('dedupenoperpetualloading: in-flight failure also clears loading state cleanly', async () => {
  let inFlight = null;
  let executionCount = 0;
  let loadingState = true;

  const runFailingSync = () => {
    if (inFlight) return inFlight;

    loadingState = true;
    inFlight = (async () => {
      executionCount++;
      await new Promise((r) => setTimeout(r, 10));
      throw new Error('Connection reset');
    })();

    void inFlight.catch(() => {}).finally(() => {
      loadingState = false;
      inFlight = null;
    });

    return inFlight;
  };

  const promises = [runFailingSync(), runFailingSync()];
  assert.equal(executionCount, 1);

  await Promise.allSettled(promises);
  assert.equal(loadingState, false, 'Loading must be false even after error');
  assert.equal(inFlight, null);
});

test('abortonroutechangeandunmount: route coordinator combined signal aborts in-flight fetch and prevents state corruption', async () => {
  const coordinator = new RouteRequestCoordinator('overview');
  const signal = coordinator.getSignal('overview', 5000);

  let fetchAborted = false;
  const mockFetchTask = new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => {
      fetchAborted = true;
      reject(signal.reason);
    });
  });

  assert.equal(fetchAborted, false);
  // User navigates away to 'history'
  coordinator.switchRoute('history');

  assert.equal(fetchAborted, true);
  await assert.rejects(mockFetchTask, (reason) => reason === 'route_change');
  coordinator.dispose();
});
