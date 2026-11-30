import { useDashboardData } from "../lib/data";

export function DashboardLoadNotice() {
  const { error, historyError } = useDashboardData();
  const message = historyError || error;
  if (!message) return null;
  return (
    <p className="dashboard-load-notice" role="status" title={message}>
      Data belum terbaru. Sinkronisasi ulang otomatis.
    </p>
  );
}
