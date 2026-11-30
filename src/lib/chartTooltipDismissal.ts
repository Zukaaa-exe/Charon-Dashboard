type DismissalOptions = {
  documentTarget: EventTarget;
  windowTarget: EventTarget;
  contains: (target: EventTarget | null) => boolean;
  dismiss: () => void;
};

export function attachChartTooltipDismissal({ documentTarget, windowTarget, contains, dismiss }: DismissalOptions): () => void {
  const outside: EventListener = (event) => {
    if (!contains(event.target)) dismiss();
  };
  const close: EventListener = () => dismiss();
  const keydown: EventListener = (event) => {
    if ((event as KeyboardEvent).key === "Escape") dismiss();
  };
  const bindings: Array<[EventTarget, string, EventListener]> = [
    [documentTarget, "pointerdown", outside],
    [documentTarget, "scroll", close],
    [documentTarget, "touchmove", close],
    [documentTarget, "touchcancel", close],
    [documentTarget, "keydown", keydown],
    [windowTarget, "resize", close],
    [windowTarget, "blur", close],
  ];
  for (const [target, type, listener] of bindings) {
    target.addEventListener(type, listener, { capture: true, passive: true });
  }
  return () => {
    for (const [target, type, listener] of bindings) target.removeEventListener(type, listener, { capture: true });
  };
}
