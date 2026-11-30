export type RectLike = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

export type TooltipPlacement = "above" | "below";

export type ChartTooltipPositionInput = {
  wrapperRect: RectLike;
  coordX?: number;
  tipWidth: number;
  tipHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  gap?: number;
  margin?: number;
};

export type ChartTooltipPositionResult = {
  left: number;
  top: number;
  placement: TooltipPlacement;
  caretX: number;
};

export function computeChartTooltipPosition({
  wrapperRect,
  coordX,
  tipWidth,
  tipHeight,
  viewportWidth,
  viewportHeight,
  gap = 10,
  margin = 10,
}: ChartTooltipPositionInput): ChartTooltipPositionResult {
  const safeTipWidth = Math.max(0, tipWidth);
  const safeTipHeight = Math.max(0, tipHeight);
  const pointX =
    wrapperRect.left +
    (coordX != null && Number.isFinite(coordX) ? coordX : wrapperRect.width / 2);

  const idealLeft = pointX - safeTipWidth / 2;
  let minX = margin;
  let maxX = Math.max(margin, viewportWidth - safeTipWidth - margin);

  if (wrapperRect.width + 16 >= safeTipWidth) {
    minX = Math.max(margin, wrapperRect.left - 8);
    maxX = Math.min(viewportWidth - safeTipWidth - margin, wrapperRect.right + 8 - safeTipWidth);
  }

  let left = Math.round(Math.max(minX, Math.min(idealLeft, Math.max(minX, maxX))));
  left = Math.round(Math.max(margin, Math.min(left, Math.max(margin, viewportWidth - safeTipWidth - margin))));

  const aboveTop = wrapperRect.top - safeTipHeight - gap;
  const belowTop = wrapperRect.bottom + gap;
  const maxTop = Math.max(margin, viewportHeight - safeTipHeight - margin);

  let top: number;
  let placement: TooltipPlacement;

  if (aboveTop >= margin) {
    top = Math.round(aboveTop);
    placement = "above";
  } else if (belowTop + safeTipHeight <= viewportHeight - margin) {
    top = Math.round(belowTop);
    placement = "below";
  } else {
    placement = aboveTop >= viewportHeight - belowTop - safeTipHeight ? "above" : "below";
    const preferredTop = placement === "above" ? aboveTop : belowTop;
    top = Math.round(Math.max(margin, Math.min(preferredTop, maxTop)));
  }

  const maxCaretX = Math.max(16, safeTipWidth - 16);
  const caretX = Math.max(16, Math.min(maxCaretX, Math.round(pointX - left)));

  return { left, top, placement, caretX };
}
