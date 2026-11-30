import { Component, type ErrorInfo, type ReactNode } from "react";

export class DashboardErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Dashboard render failed", error, info.componentStack);
  }

  componentDidUpdate(previous: Readonly<{ children: ReactNode; resetKey: string }>) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="dashboard-recovery" role="alert">
        <h1>Tampilan dashboard mengalami kendala</h1>
        <p>Data belum dapat ditampilkan. Jangan gunakan angka di layar ini untuk mengambil keputusan trading.</p>
        <p>Pemulihan tampilan tidak menjalankan perintah beli, jual, atau reset data.</p>
        <div className="dashboard-recovery-actions">
          <button type="button" onClick={() => this.setState({ failed: false })}>Coba lagi</button>
          <button type="button" onClick={() => window.location.reload()}>Muat ulang halaman</button>
        </div>
      </main>
    );
  }
}
