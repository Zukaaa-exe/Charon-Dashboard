import test from 'node:test';
import assert from 'node:assert/strict';
import { attachChartTooltipDismissal } from '../src/lib/chartTooltipDismissal.ts';

function fixture() {
  const documentTarget = new EventTarget();
  const windowTarget = new EventTarget();
  const inside = {};
  let dismissed = 0;
  const cleanup = attachChartTooltipDismissal({ documentTarget, windowTarget,
    contains: target => target === inside, dismiss: () => { dismissed++; } });
  function fire(type, target = {}, key) {
    const event = new Event(type);
    Object.defineProperty(event, 'target', { value: target });
    if (key) Object.defineProperty(event, 'key', { value: key });
    documentTarget.dispatchEvent(event);
  }
  return { fire, inside, cleanup, windowTarget, count: () => dismissed };
}

test('tap outside dismisses while a tap on chart remains inspectable', () => {
  const f = fixture();
  f.fire('pointerdown', f.inside); assert.equal(f.count(), 0);
  f.fire('pointerdown'); assert.equal(f.count(), 1);
  f.cleanup();
});

test('scroll, touch drag, cancellation and Escape dismiss without blocking native events', () => {
  const f = fixture();
  for (const type of ['scroll', 'touchmove', 'touchcancel']) f.fire(type, f.inside);
  f.fire('keydown', {}, 'ArrowRight'); assert.equal(f.count(), 3);
  f.fire('keydown', {}, 'Escape'); assert.equal(f.count(), 4);
  f.windowTarget.dispatchEvent(new Event('resize')); assert.equal(f.count(), 5);
  f.windowTarget.dispatchEvent(new Event('blur')); assert.equal(f.count(), 6);
  f.cleanup(); f.fire('pointerdown'); f.fire('scroll');
  assert.equal(f.count(), 6);
});
