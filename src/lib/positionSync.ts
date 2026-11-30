import type { PaperPosition, PaperPositionsResponse } from "./dashboardClient";

export type PaperPositionSyncResponse = PaperPositionsResponse & {
  transitions: PaperPosition[];
};

export function isOpenPositionStatus(status: string | null | undefined): boolean {
  return ["OPEN", "EXITING", "PENDING", "PENDING_CONFIRMATION"].includes(String(status || "").trim().toUpperCase());
}

export function isFailedPositionStatus(status: string | null | undefined): boolean {
  const normalized = String(status || "").trim().toUpperCase();
  return normalized === "FAILED" || normalized.includes("FAILED");
}

export function isTerminalPositionStatus(status: string | null | undefined): boolean {
  const normalized = String(status || "").trim().toUpperCase();
  return ["CLOSED", "EXPIRED", "FAILED"].includes(normalized) || (!isOpenPositionStatus(normalized) && normalized.length > 0);
}

export function captureTrackedOpenIds(positions: PaperPosition[] | null | undefined, max = 100): string[] {
  if (!positions || !Array.isArray(positions)) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const pos of positions) {
    if (pos && pos.id && isOpenPositionStatus(pos.status) && !isFailedPositionStatus(pos.status) && !seen.has(pos.id)) {
      seen.add(pos.id);
      ids.push(pos.id);
      if (ids.length >= max) break;
    }
  }
  return ids;
}

// Legacy merge function from data.tsx for repro / comparison
export function legacyMergePositionResponses(
  previous: PaperPositionsResponse | null | undefined,
  incoming: PaperPositionsResponse,
  source: "open" | "history" | "page" = "history",
): PaperPositionsResponse {
  const mergedById = new Map<string, PaperPosition>();

  if (source === "page") {
    for (const position of previous?.positions || []) {
      mergedById.set(position.id, position);
    }
    for (const position of incoming.positions || []) {
      mergedById.set(position.id, position);
    }
    return {
      ...incoming,
      offset: 0,
      limit: mergedById.size,
      positions: [...mergedById.values()],
    };
  }

  const prevPositions = previous?.positions || [];
  const prevClosedCount = prevPositions.filter((p) => !isOpenPositionStatus(p.status)).length;
  const incomingClosedTotal = Number(incoming.closed ?? incoming.total ?? 0);

  const dropStaleClosedHistory = source === "history" && (
    incomingClosedTotal <= 200 || prevClosedCount > incomingClosedTotal
  );

  for (const position of prevPositions) {
    const status = String(position.status || "").toUpperCase();
    const isOpen = isOpenPositionStatus(status);

    if (source === "open") {
      if (!isOpen) {
        mergedById.set(position.id, position);
      }
    } else if (source === "history") {
      if (isOpen) {
        mergedById.set(position.id, position);
      } else if (!dropStaleClosedHistory) {
        mergedById.set(position.id, position);
      }
    }
  }

  for (const position of incoming.positions || []) {
    const existing = mergedById.get(position.id);
    const incomingStatus = String(position.status || "").toUpperCase();
    const existingStatus = String(existing?.status || "").toUpperCase();
    if (
      source === "open"
      && existing
      && ["CLOSED", "EXPIRED"].includes(existingStatus)
      && isOpenPositionStatus(incomingStatus)
    ) {
      continue;
    }
    mergedById.set(position.id, position);
  }

  return {
    ...incoming,
    offset: 0,
    limit: mergedById.size,
    positions: [...mergedById.values()],
  };
}

export type ReconcilePositionSyncParams = {
  previous: PaperPositionsResponse | null | undefined;
  sync: PaperPositionSyncResponse;
  trackedIds?: string[];
};

export function reconcilePositionSync(params: ReconcilePositionSyncParams): PaperPositionsResponse {
  const { previous, sync, trackedIds } = params;
  const mergedById = new Map<string, PaperPosition>();
  const terminalIds = new Set<string>();
  const incomingOpenIds = new Set<string>();

  // 1. Preserve existing terminal (closed/expired) positions from memory
  for (const pos of previous?.positions || []) {
    if (!pos || !pos.id) continue;
    if (isFailedPositionStatus(pos.status)) {
      terminalIds.add(pos.id);
      continue;
    }
    if (isTerminalPositionStatus(pos.status)) {
      mergedById.set(pos.id, pos);
      terminalIds.add(pos.id);
    }
  }

  // 2. Apply authoritative transitions (closed terminal updates)
  for (const transition of sync.transitions || []) {
    if (!transition || !transition.id) continue;
    terminalIds.add(transition.id);
    if (isFailedPositionStatus(transition.status)) {
      // Evict failed positions: never retain in openList or add to closed history
      mergedById.delete(transition.id);
      continue;
    }
    mergedById.set(transition.id, transition);
  }

  // 3. Apply authoritative current open positions
  for (const openPos of sync.positions || []) {
    if (!openPos || !openPos.id) continue;
    if (isFailedPositionStatus(openPos.status)) {
      terminalIds.add(openPos.id);
      mergedById.delete(openPos.id);
      continue;
    }
    incomingOpenIds.add(openPos.id);
    // Guard against race condition: if position is already terminal, never regress to open
    if (terminalIds.has(openPos.id)) {
      continue;
    }
    mergedById.set(openPos.id, openPos);
  }

  // 4. Retain tracked / previous open positions omitted from both sync.positions and sync.transitions
  // Retain unresolved row explicitly stale/reconciling without fabricating close or pretending fresh quote
  const trackedIdSet = new Set<string>(trackedIds || []);
  for (const prevPos of previous?.positions || []) {
    if (!prevPos || !prevPos.id) continue;
    if (isFailedPositionStatus(prevPos.status)) continue;
    if (terminalIds.has(prevPos.id) || incomingOpenIds.has(prevPos.id)) continue;
    if (isOpenPositionStatus(prevPos.status) || trackedIdSet.has(prevPos.id)) {
      const unresolvedRow: PaperPosition = {
        ...prevPos,
        reconciling: true,
        stale: true,
        pnlValuation: {
          ...(prevPos.pnlValuation || {}),
          status: "stale_executable",
        },
      };
      mergedById.set(prevPos.id, unresolvedRow);
    }
  }

  // Deduplicate and partition: open positions first, then closed/terminal positions
  const openList: PaperPosition[] = [];
  const closedList: PaperPosition[] = [];
  for (const pos of mergedById.values()) {
    if (isFailedPositionStatus(pos.status)) {
      continue;
    }
    if (isOpenPositionStatus(pos.status)) {
      openList.push(pos);
    } else {
      closedList.push(pos);
    }
  }

  return {
    ...sync,
    offset: 0,
    limit: mergedById.size,
    positions: [...openList, ...closedList],
  };
}

export function mergeHistoryPositions(
  previous: PaperPositionsResponse | null | undefined,
  incoming: PaperPositionsResponse,
): PaperPositionsResponse {
  const mergedById = new Map<string, PaperPosition>();
  const terminalIds = new Set<string>();

  // 1. Existing positions from memory
  for (const pos of previous?.positions || []) {
    if (!pos || !pos.id) continue;
    if (isFailedPositionStatus(pos.status)) {
      terminalIds.add(pos.id);
      continue;
    }
    mergedById.set(pos.id, pos);
    if (isTerminalPositionStatus(pos.status)) {
      terminalIds.add(pos.id);
    }
  }

  // 2. Incoming history positions
  for (const pos of incoming.positions || []) {
    if (!pos || !pos.id) continue;
    if (isFailedPositionStatus(pos.status)) {
      terminalIds.add(pos.id);
      continue;
    }
    // History row must never regress a known terminal position to open
    if (terminalIds.has(pos.id) && isOpenPositionStatus(pos.status)) {
      continue;
    }
    mergedById.set(pos.id, pos);
    if (isTerminalPositionStatus(pos.status)) {
      terminalIds.add(pos.id);
    }
  }

  const openList: PaperPosition[] = [];
  const closedList: PaperPosition[] = [];
  for (const pos of mergedById.values()) {
    if (isFailedPositionStatus(pos.status)) {
      continue;
    }
    if (isOpenPositionStatus(pos.status)) {
      openList.push(pos);
    } else {
      closedList.push(pos);
    }
  }

  const authoritativeAccount = previous?.account ?? incoming.account;
  const authoritativeOpen = previous?.open ?? incoming.open;
  const authoritativeClosed = previous?.closed ?? incoming.closed;
  const authoritativeTotal = previous?.total ?? incoming.total;

  return {
    ...incoming,
    account: authoritativeAccount,
    open: authoritativeOpen,
    closed: authoritativeClosed ?? closedList.length,
    total: authoritativeTotal ?? (openList.length + closedList.length),
    offset: 0,
    limit: mergedById.size,
    positions: [...openList, ...closedList],
  };
}
