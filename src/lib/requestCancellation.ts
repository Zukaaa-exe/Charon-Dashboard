export function createCombinedSignal(...signals: (AbortSignal | undefined | null)[]): AbortSignal {
  const activeSignals = signals.filter((s): s is AbortSignal => Boolean(s));
  if (activeSignals.length === 0) {
    const controller = new AbortController();
    return controller.signal;
  }
  if (activeSignals.length === 1) {
    return activeSignals[0];
  }

  // Check if any is already aborted
  for (const s of activeSignals) {
    if (s.aborted) {
      const controller = new AbortController();
      controller.abort(s.reason);
      return controller.signal;
    }
  }

  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any(activeSignals);
  }

  const controller = new AbortController();
  for (const s of activeSignals) {
    s.addEventListener("abort", () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

export class RouteRequestCoordinator {
  private currentRoute = "";
  private routeController: AbortController | null = null;
  private isDisposed = false;

  constructor(initialRoute = "") {
    this.currentRoute = initialRoute;
    if (initialRoute) {
      this.routeController = new AbortController();
    }
  }

  switchRoute(nextRoute: string): void {
    if (this.routeController && this.currentRoute !== nextRoute) {
      this.routeController.abort("route_change");
    }
    this.isDisposed = false;
    this.currentRoute = nextRoute;
    this.routeController = new AbortController();
  }

  getSignal(route: string, timeoutMs?: number): AbortSignal {
    if (this.isDisposed || !this.routeController || this.currentRoute !== route) {
      this.switchRoute(route);
    }
    const routeSignal = this.routeController!.signal;
    if (timeoutMs && timeoutMs > 0 && typeof AbortSignal.timeout === "function") {
      return createCombinedSignal(routeSignal, AbortSignal.timeout(timeoutMs));
    }
    return routeSignal;
  }

  abortRoute(route: string, reason = "cancelled"): void {
    if (this.currentRoute === route && this.routeController) {
      this.routeController.abort(reason);
      this.routeController = new AbortController();
    }
  }

  dispose(): void {
    this.isDisposed = true;
    if (this.routeController) {
      this.routeController.abort("unmounted");
      this.routeController = null;
    }
  }
}
