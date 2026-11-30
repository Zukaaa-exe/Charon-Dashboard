import { useState, useEffect, type FormEvent } from "react";
import { Lock, KeyRound, ShieldAlert, ShieldCheck, ArrowRight, Eye, EyeOff } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";

export const AUTH_STORAGE_KEY = "charon_auth_key";

export function clearStoredAuthKey(): void {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function checkServerAuth(): Promise<boolean> {
  try {
    const res = await fetch("/api/auth/check", {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function isAuthValid(): boolean {
  return false;
}

export function LockScreen({ onUnlock, skipInitialCheck = false }: { onUnlock: () => void; skipInitialCheck?: boolean }) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  useEffect(() => {
    if (skipInitialCheck) return;
    let cancelled = false;
    checkServerAuth().then((isValid) => {
      if (!cancelled && isValid) onUnlock();
    });
    return () => { cancelled = true; };
  }, [onUnlock, skipInitialCheck]);

  const handleSubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    const clean = password.trim();
    if (!clean) {
      setError("Please enter the security password.");
      triggerShake();
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ password: clean }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.ok) {
        clearStoredAuthKey();
        setBusy(false);
        onUnlock();
      } else if (res.status === 429) {
        setBusy(false);
        setError("Too many attempts. Wait and try again.");
        triggerShake();
      } else {
        setBusy(false);
        setError("Invalid security key. Access denied.");
        triggerShake();
      }
    } catch {
      setBusy(false);
      setError("Failed to connect to authentication server.");
      triggerShake();
    }
  };

  const triggerShake = () => {
    setShake(true);
    setTimeout(() => setShake(false), 500);
  };

  return (
    <div className="lock-screen-wrapper">
      <ThemeToggle variant="pill" className="lock-theme-toggle" />
      <div className={`lock-screen-card ${shake ? "shake" : ""}`}>
        <div className="lock-kicker">// PROTOCOL: CHARON / AUTH GATE</div>
        
        <div className="lock-header">
          <div className="lock-icon-shield">
            <ShieldCheck size={28} />
          </div>
          <h2>CHARON SECURITY GATE</h2>
          <p>Master authentication required to view autonomous telemetry & trading controls.</p>
        </div>

        <form onSubmit={handleSubmit} className="lock-form">
          <div className="lock-input-group">
            <KeyRound size={16} className="lock-input-icon" />
            <input
              type={showPassword ? "text" : "password"}
              placeholder="Enter Master Password..."
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              autoFocus
              disabled={busy}
              autoComplete="current-password"
            />
            <button
              type="button"
              className="lock-eye-btn"
              onClick={() => setShowPassword(!showPassword)}
              tabIndex={-1}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>

          {error ? (
            <div className="lock-error-msg">
              <ShieldAlert size={14} />
              <span>{error}</span>
            </div>
          ) : null}

          <button type="submit" className="lock-submit-btn" disabled={busy || !password.trim()}>
            <span>{busy ? "Verifying…" : "Unlock Dashboard"}</span>
            <ArrowRight size={16} />
          </button>
        </form>

        <div className="lock-footer">
          <Lock size={13} />
          <span>Protected Node · End-to-End Encrypted Session</span>
        </div>
      </div>
    </div>
  );
}
