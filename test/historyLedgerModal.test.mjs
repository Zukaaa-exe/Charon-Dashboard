import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLedgerModalScope } from '../src/lib/historyLedger.ts';

test('Complete Ledger modal defaults to showing all closed positions (147) even when Today scope (31) is active', () => {
  const allPositions = Array.from({ length: 147 }, (_, i) => ({ id: String(147 - i) }));
  const scopedPositions = allPositions.slice(0, 31);

  const resolved = resolveLedgerModalScope({
    allPositions,
    scopedPositions,
    scopeLabel: 'Today',
    scopeActive: true,
    mode: 'all',
  });

  assert.equal(resolved.effectiveMode, 'all');
  assert.equal(resolved.activePositions.length, 147);
  assert.equal(resolved.subtitle, '147 total closed paper positions recorded');
});

test('Complete Ledger modal can toggle to active scope (Today: 31) and accurately labels subtitle', () => {
  const allPositions = Array.from({ length: 147 }, (_, i) => ({ id: String(147 - i) }));
  const scopedPositions = allPositions.slice(0, 31);

  const resolved = resolveLedgerModalScope({
    allPositions,
    scopedPositions,
    scopeLabel: 'Today',
    scopeActive: true,
    mode: 'scope',
  });

  assert.equal(resolved.effectiveMode, 'scope');
  assert.equal(resolved.activePositions.length, 31);
  assert.equal(resolved.subtitle, '31 closed paper positions in Today (147 total recorded)');
});

test('Complete Ledger modal falls back to allPositions when scopeActive is false', () => {
  const allPositions = Array.from({ length: 147 }, (_, i) => ({ id: String(i) }));
  const scopedPositions = allPositions.slice(0, 10);

  const resolved = resolveLedgerModalScope({
    allPositions,
    scopedPositions,
    scopeLabel: 'Today',
    scopeActive: false,
    mode: 'scope',
  });

  assert.equal(resolved.effectiveMode, 'all');
  assert.equal(resolved.activePositions.length, 147);
  assert.equal(resolved.subtitle, '147 total closed paper positions recorded');
});
