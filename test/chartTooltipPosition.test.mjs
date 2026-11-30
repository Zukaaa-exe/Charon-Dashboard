import test from "node:test";
import assert from "node:assert/strict";
import { computeChartTooltipPosition } from "../src/lib/chartTooltipPosition.ts";

test("places tooltip above chart plot without overlapping curve by default", () => {
  const wrapperRect = { left: 900, right: 1400, top: 450, bottom: 630, width: 500, height: 180 };
  const pos = computeChartTooltipPosition({
    wrapperRect,
    coordX: 250,
    tipWidth: 250,
    tipHeight: 110,
    viewportWidth: 1920,
    viewportHeight: 950,
  });
  assert.equal(pos.placement, "above");
  assert.ok(pos.top + 110 <= wrapperRect.top, `expected bottom <= ${wrapperRect.top}, got ${pos.top + 110}`);
  assert.ok(pos.left >= 10 && pos.left + 250 <= 1910);
  assert.ok(pos.caretX >= 16 && pos.caretX <= 234);
});

test("flips tooltip below chart plot when chart sits near top of viewport", () => {
  const wrapperRect = { left: 200, right: 700, top: 60, bottom: 240, width: 500, height: 180 };
  const pos = computeChartTooltipPosition({
    wrapperRect,
    coordX: 120,
    tipWidth: 240,
    tipHeight: 110,
    viewportWidth: 1440,
    viewportHeight: 900,
  });
  assert.equal(pos.placement, "below");
  assert.ok(pos.top >= wrapperRect.bottom, `expected top >= ${wrapperRect.bottom}, got ${pos.top}`);
});

test("clamps horizontally within viewport and keeps caret bounded on desktop right edge and mobile 360px", () => {
  const desktopRight = computeChartTooltipPosition({
    wrapperRect: { left: 1400, right: 1890, top: 400, bottom: 580, width: 490, height: 180 },
    coordX: 485,
    tipWidth: 260,
    tipHeight: 100,
    viewportWidth: 1920,
    viewportHeight: 950,
  });
  assert.ok(desktopRight.left >= 10 && desktopRight.left + 260 <= 1910);
  assert.ok(desktopRight.caretX >= 16 && desktopRight.caretX <= 244);

  const mobile = computeChartTooltipPosition({
    wrapperRect: { left: 16, right: 344, top: 300, bottom: 480, width: 328, height: 180 },
    coordX: 320,
    tipWidth: 260,
    tipHeight: 110,
    viewportWidth: 360,
    viewportHeight: 780,
  });
  assert.ok(mobile.left >= 10 && mobile.left + 260 <= 350, `mobile left=${mobile.left}`);
  assert.ok(mobile.caretX >= 16 && mobile.caretX <= 244, `mobile caretX=${mobile.caretX}`);
});
