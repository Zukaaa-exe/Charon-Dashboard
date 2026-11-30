export type LedgerModalScopeMode = "all" | "scope";

export function resolveLedgerModalScope<T>({
  allPositions,
  scopedPositions,
  scopeLabel,
  scopeActive = false,
  mode = "all",
}: {
  allPositions: T[];
  scopedPositions?: T[];
  scopeLabel?: string;
  scopeActive?: boolean;
  mode?: LedgerModalScopeMode;
}): {
  activePositions: T[];
  subtitle: string;
  effectiveMode: LedgerModalScopeMode;
} {
  const canUseScope = mode === "scope" && scopeActive && Array.isArray(scopedPositions);
  if (canUseScope) {
    const label = scopeLabel || "Selected Scope";
    return {
      activePositions: scopedPositions,
      subtitle: `${scopedPositions.length} closed paper positions in ${label} (${allPositions.length} total recorded)`,
      effectiveMode: "scope",
    };
  }
  return {
    activePositions: allPositions,
    subtitle: `${allPositions.length} total closed paper positions recorded`,
    effectiveMode: "all",
  };
}
