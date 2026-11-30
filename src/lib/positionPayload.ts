type PositionPayloadOptions = { sync?: boolean; closedOnly?: boolean };

function invalidPositions(): never {
  throw new Error("Respons posisi tidak valid. Data terakhir dipertahankan; coba muat ulang data.");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function assertPositionPayload(value: unknown, options: PositionPayloadOptions = {}): void {
  if (!isRecord(value) || !Array.isArray(value.positions)) invalidPositions();
  for (const key of ["total", "open", "closed"]) {
    const count = value[key];
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) invalidPositions();
  }
  const validateRows = (rows: unknown, allowed?: string[]) => {
    if (!Array.isArray(rows)) invalidPositions();
    for (const row of rows) {
      if (!isRecord(row) || typeof row.id !== "string" || !row.id.trim()
        || typeof row.status !== "string" || !row.status.trim()) invalidPositions();
      const status = row.status.trim().toUpperCase();
      if (allowed && !allowed.includes(status)) invalidPositions();
      for (const key of ["pnlSol", "pnlPct"]) {
        const field = row[key];
        if (field != null && (typeof field !== "number" || !Number.isFinite(field))) invalidPositions();
      }
    }
  };
  const closedStatuses = ["CLOSED", "EXPIRED"];
  const syncTransitionStatuses = ["CLOSED", "EXPIRED", "FAILED"];
  validateRows(value.positions, options.sync
    ? ["OPEN", "EXITING", "PENDING", "PENDING_CONFIRMATION"]
    : options.closedOnly ? closedStatuses : undefined);
  if (options.sync) validateRows(value.transitions, syncTransitionStatuses);
}
