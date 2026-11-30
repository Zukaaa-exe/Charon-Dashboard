import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyThemeToDocument,
  computeNextToggleTheme,
  DARK_THEME_COLOR,
  LIGHT_THEME_COLOR,
  normalizeThemePreference,
  readStoredThemePreference,
  resolveTheme,
  THEME_STORAGE_KEY,
  writeStoredThemePreference,
} from '../src/lib/theme.ts';

test('normalizeThemePreference defaults unknown inputs cleanly to system', () => {
  assert.equal(normalizeThemePreference('dark'), 'dark');
  assert.equal(normalizeThemePreference('light'), 'light');
  assert.equal(normalizeThemePreference('system'), 'system');
  assert.equal(normalizeThemePreference(null), 'system');
  assert.equal(normalizeThemePreference(undefined), 'system');
  assert.equal(normalizeThemePreference('neon-invalid'), 'system');
});

test('resolveTheme respects explicit choices and follows system when pref=system', () => {
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
});

test('computeNextToggleTheme flips resolved theme in one tap', () => {
  assert.equal(computeNextToggleTheme('light'), 'dark');
  assert.equal(computeNextToggleTheme('dark'), 'light');
});

test('storage helpers persist and tolerate throwing/missing storage', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, v); },
  };
  assert.equal(readStoredThemePreference(mockStorage), 'system');
  writeStoredThemePreference('dark', mockStorage);
  assert.equal(store.get(THEME_STORAGE_KEY), 'dark');
  assert.equal(readStoredThemePreference(mockStorage), 'dark');

  const throwingStorage = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('quota'); },
  };
  assert.doesNotThrow(() => writeStoredThemePreference('light', throwingStorage));
  assert.equal(readStoredThemePreference(throwingStorage), 'system');
});

test('applyThemeToDocument sets dataset.theme, dataset.themePref, colorScheme and theme-color meta', () => {
  let metaContent = LIGHT_THEME_COLOR;
  const mockDoc = {
    documentElement: {
      dataset: {},
      style: { colorScheme: 'light' },
    },
    querySelector: (sel) => (sel === 'meta[name="theme-color"]'
      ? { setAttribute: (_name, val) => { metaContent = val; } }
      : null),
  };

  assert.equal(applyThemeToDocument('system', mockDoc, true), 'dark');
  assert.equal(mockDoc.documentElement.dataset.themePref, 'system');
  assert.equal(mockDoc.documentElement.dataset.theme, 'dark');
  assert.equal(mockDoc.documentElement.style.colorScheme, 'dark');
  assert.equal(metaContent, DARK_THEME_COLOR);

  assert.equal(applyThemeToDocument('light', mockDoc, true), 'light');
  assert.equal(mockDoc.documentElement.dataset.themePref, 'light');
  assert.equal(mockDoc.documentElement.dataset.theme, 'light');
  assert.equal(mockDoc.documentElement.style.colorScheme, 'light');
  assert.equal(metaContent, LIGHT_THEME_COLOR);
});
