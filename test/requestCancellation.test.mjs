import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCombinedSignal,
  RouteRequestCoordinator,
} from '../src/lib/requestCancellation.ts';

test('createCombinedSignal: aborts when parent signal aborts', () => {
  const parentController = new AbortController();
  const combined = createCombinedSignal(parentController.signal, AbortSignal.timeout(5000));

  assert.equal(combined.aborted, false);
  parentController.abort('route_navigated');
  assert.equal(combined.aborted, true);
  assert.equal(combined.reason, 'route_navigated');
});

test('createCombinedSignal: already aborted signal returns immediately aborted', () => {
  const abortedController = new AbortController();
  abortedController.abort('immediate');
  const combined = createCombinedSignal(abortedController.signal);
  assert.equal(combined.aborted, true);
  assert.equal(combined.reason, 'immediate');
});

test('abortonroutechangeandunmount: RouteRequestCoordinator aborts old route on page switch and unmount', () => {
  const coordinator = new RouteRequestCoordinator();

  const overviewSignal = coordinator.getSignal('overview', 10000);
  assert.equal(overviewSignal.aborted, false);

  // Switch to positions route
  coordinator.switchRoute('positions');
  // Old overview signal MUST be aborted
  assert.equal(overviewSignal.aborted, true);
  assert.equal(overviewSignal.reason, 'route_change');

  // New positions route signal is active
  const positionsSignal = coordinator.getSignal('positions', 10000);
  assert.equal(positionsSignal.aborted, false);

  // Unmount aborts all
  coordinator.dispose();
  assert.equal(positionsSignal.aborted, true);
  assert.equal(positionsSignal.reason, 'unmounted');
});

test('createCombinedSignal: does not globally abort unrelated signals or other active consumers', () => {
  const sharedTransportController = new AbortController();
  const routeController = new AbortController();

  const fetchSignal = createCombinedSignal(routeController.signal);
  assert.equal(fetchSignal.aborted, false);
  assert.equal(sharedTransportController.signal.aborted, false);

  // Abort route fetch
  routeController.abort('route_cancelled');
  assert.equal(fetchSignal.aborted, true);

  // Shared transport MUST remain intact
  assert.equal(sharedTransportController.signal.aborted, false);
});

test('strictModeReArm: RouteRequestCoordinator re-arms on remount or switchRoute after dispose', () => {
  const coordinator = new RouteRequestCoordinator('overview');
  const signal1 = coordinator.getSignal('overview', 10000);
  assert.equal(signal1.aborted, false);

  // StrictMode cleanup 1: unmount
  coordinator.dispose();
  assert.equal(signal1.aborted, true);
  assert.equal(signal1.reason, 'unmounted');

  // StrictMode remount 2: route effect or fetch runs for 'overview'
  coordinator.switchRoute('overview');
  const signal2 = coordinator.getSignal('overview', 10000);
  assert.equal(signal2.aborted, false, 'Signal on remount must not be aborted');

  // Also if getSignal is called directly after dispose without switchRoute
  coordinator.dispose();
  assert.equal(signal2.aborted, true);
  const signal3 = coordinator.getSignal('positions', 10000);
  assert.equal(signal3.aborted, false, 'Signal for next route after dispose must be active');
});

