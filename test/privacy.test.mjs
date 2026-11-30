import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyHidePnlToDocument,
  displaySol,
  displaySolOrDash,
  displayUsd,
  HIDE_PNL_STORAGE_KEY,
  MASKED_SOL,
  MASKED_USD,
  readStoredHidePnl,
  writeStoredHidePnl,
} from '../src/lib/privacy.ts';

test('privacy storage helpers persist and tolerate throwing/missing storage', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, v); },
  };
  assert.equal(readStoredHidePnl(mockStorage), false);
  writeStoredHidePnl(true, mockStorage);
  assert.equal(store.get(HIDE_PNL_STORAGE_KEY), '1');
  assert.equal(readStoredHidePnl(mockStorage), true);

  writeStoredHidePnl(false, mockStorage);
  assert.equal(store.get(HIDE_PNL_STORAGE_KEY), '0');
  assert.equal(readStoredHidePnl(mockStorage), false);

  const throwingStorage = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('quota'); },
  };
  assert.doesNotThrow(() => writeStoredHidePnl(true, throwingStorage));
  assert.equal(readStoredHidePnl(throwingStorage), false);
});

test('applyHidePnlToDocument sets dataset.hidePnl attribute', () => {
  const mockDoc = { documentElement: { dataset: {} } };
  assert.equal(applyHidePnlToDocument(true, mockDoc), true);
  assert.equal(mockDoc.documentElement.dataset.hidePnl, 'true');
  assert.equal(applyHidePnlToDocument(false, mockDoc), false);
  assert.equal(mockDoc.documentElement.dataset.hidePnl, 'false');
});

test('displaySol, displaySolOrDash, and displayUsd mask only when hidePnl is true', () => {
  assert.equal(displaySol(0.044, false, true), '+0.044 SOL');
  assert.equal(displaySol(0.044, true, true), MASKED_SOL);

  assert.equal(displaySolOrDash(null, true), '—');
  assert.equal(displaySolOrDash(undefined, true), '—');
  assert.equal(displaySolOrDash(1.25, true), MASKED_SOL);
  assert.equal(displaySolOrDash(1.25, false), '1.250 SOL');

  assert.equal(displayUsd(1, 150, false, true), '+$150.00');
  assert.equal(displayUsd(1, 150, true, true), MASKED_USD);
});
