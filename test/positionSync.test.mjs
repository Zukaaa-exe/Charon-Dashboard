import test from 'node:test';
import assert from 'node:assert/strict';
import {
  legacyMergePositionResponses,
  reconcilePositionSync,
  mergeHistoryPositions,
  isOpenPositionStatus,
  isTerminalPositionStatus,
  captureTrackedOpenIds,
} from '../src/lib/positionSync.ts';
import { assertPositionPayload } from '../src/lib/positionPayload.ts';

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

test('repro: legacy merge removes missing open position before closed response arrives', () => {
  const prev = {
    total: 2,
    open: 2,
    closed: 0,
    positions: [
      createMockPosition('pos-1', 'OPEN'),
      createMockPosition('pos-2', 'OPEN'),
    ],
  };

  const incomingOpenOnly = {
    total: 2,
    open: 1,
    closed: 1,
    positions: [
      createMockPosition('pos-2', 'OPEN'),
    ],
  };

  const merged = legacyMergePositionResponses(prev, incomingOpenOnly, 'open');

  assert.equal(merged.positions.some(p => p.id === 'pos-1'), false, 'Legacy merge drops pos-1 completely');
  assert.equal(merged.positions.length, 1);
});

test('atomicterminaltransition: reconcilePositionSync atomically transitions open to closed in single update', () => {
  const prev = {
    total: 2,
    open: 2,
    closed: 0,
    positions: [
      createMockPosition('pos-1', 'OPEN'),
      createMockPosition('pos-2', 'OPEN'),
    ],
  };

  const syncResponse = {
    total: 2,
    open: 1,
    closed: 1,
    positions: [
      createMockPosition('pos-2', 'OPEN'),
    ],
    transitions: [
      createMockPosition('pos-1', 'CLOSED', {
        result: 'WIN',
        exitPrice: 1.5,
        pnlSol: 0.5,
        closedAt: '2026-10-22T12:00:00Z',
      }),
    ],
  };

  const trackedIds = captureTrackedOpenIds(prev.positions);
  assert.deepEqual(trackedIds, ['pos-1', 'pos-2']);

  const next = reconcilePositionSync({
    previous: prev,
    sync: syncResponse,
    trackedIds,
  });

  const pos1 = next.positions.find(p => p.id === 'pos-1');
  assert.ok(pos1, 'pos-1 must exist in the reconciled positions list');
  assert.equal(pos1.status, 'CLOSED');
  assert.equal(pos1.result, 'WIN');
  assert.equal(pos1.pnlSol, 0.5);

  const pos2 = next.positions.find(p => p.id === 'pos-2');
  assert.ok(pos2, 'pos-2 must exist in the reconciled positions list');
  assert.equal(pos2.status, 'OPEN');

  assert.equal(next.open, 1);
  assert.equal(next.closed, 1);
  assert.equal(next.positions.length, 2);
});

test('newclosedoldID: old open ID transitioned via positionSync is retained across subsequent shallow history hydration', () => {
  const oldOpenPos = createMockPosition('pos-old-999', 'OPEN', {
    openedAt: '2026-10-01T00:00:00Z',
  });

  const prev = {
    total: 1,
    open: 1,
    closed: 0,
    positions: [oldOpenPos],
  };

  const syncResponse = {
    total: 500,
    open: 0,
    closed: 500,
    positions: [],
    transitions: [
      createMockPosition('pos-old-999', 'CLOSED', {
        result: 'WIN',
        pnlSol: 1.2,
        closedAt: '2026-10-22T11:00:00Z',
      }),
    ],
  };

  const trackedIds = captureTrackedOpenIds(prev.positions);
  const afterSync = reconcilePositionSync({
    previous: prev,
    sync: syncResponse,
    trackedIds,
  });

  const transitioned = afterSync.positions.find(p => p.id === 'pos-old-999');
  assert.ok(transitioned, 'pos-old-999 is captured in transitions');
  assert.equal(transitioned.status, 'CLOSED');

  // Next, history page 1 (first 200 of 500 items) arrives.
  // Because pos-old-999 was closed further back in time, it is NOT in this shallow 200-item page!
  const shallowHistoryPage = {
    total: 500,
    open: 0,
    closed: 500,
    offset: 0,
    limit: 200,
    positions: Array.from({ length: 200 }, (_, i) => createMockPosition(`pos-recent-${i}`, 'CLOSED')),
  };

  const afterHistory = mergeHistoryPositions(afterSync, shallowHistoryPage);

  // pos-old-999 MUST NOT be dropped by shallow history hydration!
  const oldPosInHistory = afterHistory.positions.find(p => p.id === 'pos-old-999');
  assert.ok(oldPosInHistory, 'pos-old-999 must still exist after shallow history page merge');
  assert.equal(oldPosInHistory.status, 'CLOSED');
  assert.equal(oldPosInHistory.pnlSol, 1.2);
});

test('races staleopen afterterminal: out-of-order stale open sync never regresses terminal position to open', () => {
  const prev = {
    total: 1,
    open: 0,
    closed: 1,
    positions: [
      createMockPosition('pos-1', 'CLOSED', {
        result: 'WIN',
        exitPrice: 2.0,
        pnlSol: 1.0,
      }),
    ],
  };

  // Delayed / stale open sync arrives saying pos-1 is still OPEN
  const staleSyncResponse = {
    total: 1,
    open: 1,
    closed: 0,
    positions: [
      createMockPosition('pos-1', 'OPEN', { currentPrice: 1.8 }),
    ],
    transitions: [],
  };

  const reconciled = reconcilePositionSync({
    previous: prev,
    sync: staleSyncResponse,
    trackedIds: [],
  });

  const pos1 = reconciled.positions.find(p => p.id === 'pos-1');
  assert.ok(pos1, 'pos-1 must still exist');
  assert.equal(pos1.status, 'CLOSED', 'pos-1 MUST NOT regress to OPEN');
  assert.equal(pos1.pnlSol, 1.0, 'pos-1 terminal pnl must be preserved');
});

test('duplicateidentity: identical IDs across positions and transitions are deduped stably', () => {
  const syncWithDuplicates = {
    total: 2,
    open: 1,
    closed: 1,
    positions: [
      createMockPosition('pos-dup', 'OPEN', { currentPrice: 1.1 }),
      createMockPosition('pos-dup', 'OPEN', { currentPrice: 1.2 }),
      createMockPosition('pos-unique', 'OPEN'),
    ],
    transitions: [
      createMockPosition('pos-dup', 'CLOSED', { pnlSol: 0.3 }),
      createMockPosition('pos-dup', 'CLOSED', { pnlSol: 0.35 }),
    ],
  };

  const reconciled = reconcilePositionSync({
    previous: null,
    sync: syncWithDuplicates,
    trackedIds: ['pos-dup'],
  });

  const ids = reconciled.positions.map(p => p.id);
  const uniqueIds = new Set(ids);
  assert.equal(ids.length, uniqueIds.size, 'No duplicate IDs in reconciled positions');

  // pos-dup was in transitions, so terminal status wins over duplicate open
  const posDup = reconciled.positions.find(p => p.id === 'pos-dup');
  assert.equal(posDup.status, 'CLOSED');
});

test('historyslowresponsenotresurrect: slow history response never resurrects terminal position to open', () => {
  const prev = {
    total: 1,
    open: 0,
    closed: 1,
    positions: [
      createMockPosition('pos-1', 'CLOSED', { pnlSol: 0.5 }),
    ],
  };

  // A slow history payload that was dispatched before pos-1 completed,
  // or a malformed history payload containing an open position:
  const slowHistoryPayload = {
    total: 1,
    open: 1,
    closed: 0,
    offset: 0,
    limit: 10,
    positions: [
      createMockPosition('pos-1', 'OPEN'),
    ],
  };

  const merged = mergeHistoryPositions(prev, slowHistoryPayload);
  const pos1 = merged.positions.find(p => p.id === 'pos-1');
  assert.ok(pos1);
  assert.equal(pos1.status, 'CLOSED', 'pos-1 must remain CLOSED and not be resurrected to OPEN');
});

test('missingopenretention: reconcilePositionSync retains tracked open position as stale/reconciling when omitted by server', () => {
  const prev = {
    total: 1,
    open: 1,
    closed: 0,
    positions: [
      createMockPosition('pos-open-1', 'OPEN', {
        pnlSol: 0.5,
        entryPrice: 1.0,
        currentPrice: 1.5,
        pnlValuation: { status: 'fresh_executable', quoteAgeMs: 500 },
      }),
    ],
  };

  const trackedIds = captureTrackedOpenIds(prev.positions);
  assert.deepEqual(trackedIds, ['pos-open-1']);

  // Server response omits pos-open-1 from positions AND transitions
  const syncResponse = {
    total: 0,
    open: 0,
    closed: 0,
    positions: [],
    transitions: [],
  };

  const reconciled = reconcilePositionSync({
    previous: prev,
    sync: syncResponse,
    trackedIds,
  });

  // pos-open-1 MUST NOT vanish
  const pos = reconciled.positions.find(p => p.id === 'pos-open-1');
  assert.ok(pos, 'pos-open-1 must be retained in reconciled positions');
  assert.notEqual(pos.status, 'CLOSED', 'Must NOT fabricate close');
  assert.equal(pos.reconciling, true, 'Must be marked reconciling');
  assert.equal(pos.stale, true, 'Must be marked stale');
  assert.equal(pos.pnlValuation?.status, 'stale_executable', 'Must not pretend fresh quote');
  assert.equal(pos.entryPrice, 1.0, 'Original entry price preserved');
  assert.equal(pos.pnlSol, 0.5, 'Original pnlSol preserved without fake exit');
});

test('mergeHistoryPositions preserves authoritative sync account and does not inflate totals post reset', () => {
  const currentPositionsAfterSync = {
    total: 0,
    open: 0,
    closed: 0,
    account: {
      balanceSol: 20.0,
      equitySol: 20.0,
      realizedPnlSol: 0.0,
      unrealizedPnlSol: 0.0,
      roiPct: 0.0,
    },
    positions: [],
  };

  // Stale history page arrives with older account snapshot and old closed trades
  const olderHistoryPageResponse = {
    total: 10,
    open: 0,
    closed: 10,
    account: {
      balanceSol: 5.0, // Stale balance
      equitySol: 5.0,
      realizedPnlSol: -5.0,
      unrealizedPnlSol: 0.0,
      roiPct: -50.0,
    },
    offset: 0,
    limit: 200,
    positions: [
      createMockPosition('pos-old-1', 'CLOSED', { pnlSol: -1.0 }),
    ],
  };

  const merged = mergeHistoryPositions(currentPositionsAfterSync, olderHistoryPageResponse);

  // Authoritative sync account MUST be preserved
  assert.equal(merged.account?.balanceSol, 20.0, 'Sync balanceSol must not be clobbered');
  assert.equal(merged.account?.realizedPnlSol, 0.0, 'Sync realizedPnlSol must not be clobbered');

  // Authoritative post-reset sync counts MUST be preserved, not inflated by history
  assert.equal(merged.closed, 0, 'Post-reset closed count must not be inflated');
  assert.equal(merged.total, 0, 'Post-reset total count must not be inflated');
});


test('evict failed position: reconcilePositionSync evicts failed transitions from openList and avoids recurring polling', () => {
  const prev = {
    total: 2,
    open: 2,
    closed: 0,
    positions: [
      createMockPosition('5730', 'OPEN', { name: 'Boobie' }),
      createMockPosition('5731', 'OPEN', { name: 'Other' }),
    ],
  };

  const trackedIds = captureTrackedOpenIds(prev.positions);
  assert.deepEqual(trackedIds, ['5730', '5731']);

  // Server returns 5730 in transitions with status FAILED (e.g. SLIPPAGE_LIMIT_EXCEEDED)
  const syncResponse = {
    total: 1,
    open: 1,
    closed: 0,
    positions: [
      createMockPosition('5731', 'OPEN', { name: 'Other' }),
    ],
    transitions: [
      createMockPosition('5730', 'FAILED', {
        name: 'Boobie',
        exitReason: 'SLIPPAGE_LIMIT_EXCEEDED',
      }),
    ],
  };

  const next = reconcilePositionSync({
    previous: prev,
    sync: syncResponse,
    trackedIds,
  });

  // 5730 MUST be completely evicted from positions (neither in openList nor polluting closedList)
  const found5730 = next.positions.find(p => p.id === '5730');
  assert.equal(found5730, undefined, '5730 must be evicted from positions');

  // 5731 remains open
  const found5731 = next.positions.find(p => p.id === '5731');
  assert.ok(found5731, '5731 must remain open');
  assert.equal(found5731.status, 'OPEN');

  // Next polling cycle: captureTrackedOpenIds must NOT include 5730
  const nextTrackedIds = captureTrackedOpenIds(next.positions);
  assert.deepEqual(nextTrackedIds, ['5731'], 'Recurring polling must not track evicted failed position');
});

test('position-sync validation + reconciliation evicts FAILED entry transition (RIZZMAS67 repro)', () => {
  const prev = {
    total: 1,
    open: 1,
    closed: 0,
    positions: [
      createMockPosition('5919', 'OPEN', {
        name: 'RIZZMAS67-SOL',
        entryStatus: 'SUBMITTED_PAPER',
        entryExecutionStatus: 'SUBMITTED_PAPER',
        entryPending: true,
        pnlSol: null,
        pnlPct: null,
      }),
    ],
  };

  const trackedIds = captureTrackedOpenIds(prev.positions);
  assert.deepEqual(trackedIds, ['5919']);

  const syncResponse = {
    total: 0,
    open: 0,
    closed: 0,
    positions: [],
    transitions: [
      createMockPosition('5919', 'FAILED', {
        name: 'RIZZMAS67-SOL',
        entryStatus: 'SIMULATED_FAILED',
        entryExecutionStatus: 'SIMULATED_FAILED',
        pnlSol: null,
        pnlPct: null,
        openedAt: null,
        closedAt: null,
      }),
    ],
  };

  assert.doesNotThrow(() => assertPositionPayload(syncResponse, { sync: true }));

  const next = reconcilePositionSync({
    previous: prev,
    sync: syncResponse,
    trackedIds,
  });

  assert.equal(next.positions.find(p => p.id === '5919'), undefined, '5919 must be evicted after FAILED transition');
  assert.equal(next.open, 0);
  assert.deepEqual(captureTrackedOpenIds(next.positions), []);
});
