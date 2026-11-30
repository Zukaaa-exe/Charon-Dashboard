import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { computeChartTooltipPosition } from "../lib/chartTooltipPosition";

type ChartTooltipPortalProps = {
  active?: boolean;
  coordinate?: { x?: number; y?: number };
  anchorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
};

export function ChartTooltipPortal({
  active,
  coordinate,
  anchorRef,
  children,
}: ChartTooltipPortalProps) {
  const portalRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!active || typeof document === "undefined") return;

    const updatePosition = () => {
      const el = portalRef.current;
      const rootAnchor = anchorRef.current;
      if (!el || !rootAnchor) return;

      const anchorEl = (rootAnchor.querySelector(".recharts-wrapper") as HTMLElement | null) ?? rootAnchor;
      const wrapperRect = anchorEl.getBoundingClientRect();
      if (wrapperRect.width <= 0 || wrapperRect.height <= 0) return;

      const tipWidth = el.offsetWidth || 240;
      const tipHeight = el.offsetHeight || 110;
      const pos = computeChartTooltipPosition({
        wrapperRect,
        coordX: coordinate?.x,
        tipWidth,
        tipHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      });

      el.style.transform = `translate3d(${pos.left}px, ${pos.top}px, 0)`;
      el.dataset.placement = pos.placement;
      el.style.setProperty("--caret-x", `${pos.caretX}px`);
    };

    updatePosition();
    window.addEventListener("scroll", updatePosition, { capture: true, passive: true });
    window.addEventListener("resize", updatePosition, { passive: true });
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [active, coordinate?.x, coordinate?.y, anchorRef, children]);

  if (!active || typeof document === "undefined") return null;

  return createPortal(
    <div ref={portalRef} className="chart-tooltip-portal" data-placement="above">
      {children}
    </div>,
    document.body,
  );
}
