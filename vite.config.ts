import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* ------------------------------------------------------------------ */
/* Auth gate                                                           */
/* - fail-closed when DASHBOARD_PASSWORD is missing                    */
/* - opaque session tokens (never the password) in HttpOnly cookie     */
/* - normalized /api guard, per-IP progressive cooldown + global cap   */
/* ------------------------------------------------------------------ */

const SESSION_COOKIE = "charon_sess";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_IDLE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS_PER_KEY = 5;
const MAX_ATTEMPTS_GLOBAL = 120;
const ATTEMPT_WINDOW_MS = 60_000;
const COOLDOWN_MS = [60_000, 300_000, 900_000] as const;
const STRIKE_RESET_MS = 30 * 60_000;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const MAX_LOGIN_BODY_BYTES = 4096;

type SessionEntry = { expiresAt: number; lastSeenAt: number };
type AttemptBucket = {
  count: number;
  reset: number;
  strikes: number;
  blockedUntil: number;
  lastFailureAt: number;
};

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

function sameSecret(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

function sendJson(res: any, status: number, payload: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(payload));
}

export function createAuthGate(expectedPassword: string) {
  const sessions = new Map<string, SessionEntry>();
  const buckets = new Map<string, AttemptBucket>();
  let globalBucket = { count: 0, reset: Date.now() + ATTEMPT_WINDOW_MS };

  const clientKey = (req: any): string => {
    const forwarded = String(req?.headers?.["x-forwarded-for"] || "").split(",")[0].trim();
    return forwarded || req?.socket?.remoteAddress || "unknown";
  };

  const cookieFlags = (req: any): string => {
    const proto = String(req?.headers?.["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
    const remote = String(req?.socket?.remoteAddress || "");
    const isLoopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remote);
    const isSecure = proto === "https" || Boolean(req?.socket?.encrypted) || !isLoopback;
    return `Path=/; HttpOnly; SameSite=Lax${isSecure ? "; Secure" : ""}`;
  };

  const bucketFor = (key: string) => {
    const now = Date.now();
    if (globalBucket.reset <= now) globalBucket = { count: 0, reset: now + ATTEMPT_WINDOW_MS };
    let bucket = buckets.get(key);
    if (bucket && bucket.lastFailureAt && now - bucket.lastFailureAt > STRIKE_RESET_MS && bucket.blockedUntil <= now) {
      buckets.delete(key);
      bucket = undefined;
    }
    if (bucket && bucket.blockedUntil > now) {
      return {
        limited: true,
        retryAfter: Math.max(1, Math.ceil((bucket.blockedUntil - now) / 1000)),
      };
    }
    if (!bucket || bucket.reset <= now) {
      bucket = {
        count: 0,
        reset: now + ATTEMPT_WINDOW_MS,
        strikes: bucket ? bucket.strikes : 0,
        blockedUntil: 0,
        lastFailureAt: bucket ? bucket.lastFailureAt : 0,
      };
      buckets.set(key, bucket);
    }
    if (buckets.size > 2000) {
      for (const [k, b] of buckets) {
        if (b.blockedUntil <= now && b.reset <= now && (!b.lastFailureAt || now - b.lastFailureAt > STRIKE_RESET_MS)) {
          buckets.delete(k);
        }
      }
    }
    const keyLimited = bucket.count >= MAX_ATTEMPTS_PER_KEY;
    const globalLimited = globalBucket.count >= MAX_ATTEMPTS_GLOBAL;
    if (keyLimited || globalLimited) {
      const until = Math.max(keyLimited ? bucket.reset : 0, globalLimited ? globalBucket.reset : 0);
      return {
        limited: true,
        retryAfter: Math.max(1, Math.ceil((until - now) / 1000)),
      };
    }
    return { limited: false, retryAfter: 0 };
  };

  const recordFailure = (key: string, req: any) => {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { count: 0, reset: now + ATTEMPT_WINDOW_MS, strikes: 0, blockedUntil: 0, lastFailureAt: 0 };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    bucket.lastFailureAt = now;
    globalBucket.count += 1;
    if (bucket.count >= MAX_ATTEMPTS_PER_KEY) {
      bucket.strikes += 1;
      const cooldown = COOLDOWN_MS[Math.min(bucket.strikes - 1, COOLDOWN_MS.length - 1)];
      bucket.blockedUntil = now + cooldown;
      bucket.reset = bucket.blockedUntil;
      bucket.count = 0;
    }
    const remote = clientKey(req);
    console.warn(`[auth-gate] failed login attempt from ${remote} at ${new Date(now).toISOString()}`);
  };

  const issueSession = (): string => {
    const now = Date.now();
    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, { expiresAt: now + SESSION_TTL_MS, lastSeenAt: now });
    if (sessions.size > 5000) {
      for (const [t, entry] of sessions) {
        if (entry.expiresAt <= now || now - entry.lastSeenAt > SESSION_IDLE_TTL_MS) {
          sessions.delete(t);
        }
      }
    }
    return token;
  };

  const tokenOf = (req: any): string | null => {
    const cookie = String(req?.headers?.cookie || "");
    const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([a-f0-9]{64})(?=$|[;\\s])`));
    return match && TOKEN_PATTERN.test(match[1]) ? match[1] : null;
  };

  const isAuthenticated = (req: any): boolean => {
    const token = tokenOf(req);
    if (!token) return false;
    const entry = sessions.get(token);
    if (!entry) return false;
    const now = Date.now();
    if (now >= entry.expiresAt || now - entry.lastSeenAt > SESSION_IDLE_TTL_MS) {
      sessions.delete(token);
      return false;
    }
    entry.lastSeenAt = now;
    return true;
  };

  const isBlockedProbe = (lowerUrl: string): boolean =>
    lowerUrl.includes("..") ||
    lowerUrl.includes("/.ssh") ||
    lowerUrl.includes("/.config") ||
    lowerUrl.includes("/.git") ||
    lowerUrl.includes("/root/") ||
    lowerUrl.includes(".kdbx") ||
    lowerUrl.includes(".pem") ||
    lowerUrl.includes(".key") ||
    lowerUrl.includes(".env") ||
    lowerUrl.includes("vite.config") ||
    lowerUrl.includes("tsconfig") ||
    lowerUrl.includes("package.json") ||
    lowerUrl.startsWith("/etc/") ||
    lowerUrl.startsWith("/proc/") ||
    lowerUrl.startsWith("/sys/") ||
    lowerUrl.startsWith("/dev/") ||
    /\.(wasm|ya?ml|toml|xml|ini|conf|sql|bak|zip|tar|gz|sh|php|aspx?|jsp|cgi)$/i.test(lowerUrl) ||
    lowerUrl.includes("miner-") ||
    lowerUrl.includes("actuator") ||
    lowerUrl.includes("solr") ||
    lowerUrl.includes("telescope") ||
    lowerUrl.includes("geoserver") ||
    lowerUrl.includes("wp-") ||
    lowerUrl.includes("docker-compose") ||
    lowerUrl.includes("compose.yml") ||
    lowerUrl.includes("compose.yaml") ||
    lowerUrl.includes("application_default_credentials") ||
    (!lowerUrl.startsWith("/api/") && lowerUrl.endsWith(".json"));

  const middleware = (req: any, res: any, next: any) => {
    const rawUrl = req.url ? String(req.url).split("?")[0] : "";
    let decodedUrl = "";
    try {
      decodedUrl = decodeURIComponent(rawUrl);
    } catch {
      sendJson(res, 400, { ok: false, error: "Bad request" }, { "Cache-Control": "no-store" });
      return;
    }
    const normalizedUrl = decodedUrl.replace(/\/{2,}/g, "/");
    const lowerUrl = normalizedUrl.toLowerCase();

    if (isBlockedProbe(lowerUrl)) {
      res.writeHead(404, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
      res.end("Not Found");
      return;
    }

    // Fail closed: an empty password must never mean "no auth".
    if (!expectedPassword) {
      sendJson(
        res,
        503,
        { ok: false, error: "Dashboard login is not configured. Access disabled." },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (normalizedUrl === "/api/auth/verify" && req.method === "POST") {
      const key = clientKey(req);
      const limit = bucketFor(key);
      if (limit.limited) {
        sendJson(res, 429, { ok: false, error: "Too many attempts. Try again later." }, {
          "Retry-After": String(limit.retryAfter),
          "Cache-Control": "no-store",
        });
        return;
      }

      let body = "";
      let tooLarge = false;
      req.on("data", (chunk: any) => {
        if (tooLarge) return;
        body += chunk;
        if (body.length > MAX_LOGIN_BODY_BYTES) tooLarge = true;
      });
      req.on("end", () => {
        if (tooLarge) {
          sendJson(res, 413, { ok: false, error: "Bad request" }, { "Cache-Control": "no-store" });
          return;
        }
        let supplied = "";
        try {
          supplied = String(JSON.parse(body || "{}").password ?? "").trim();
        } catch {
          sendJson(res, 400, { ok: false, error: "Bad request" }, { "Cache-Control": "no-store" });
          return;
        }
        if (!supplied || !sameSecret(supplied, expectedPassword)) {
          recordFailure(key, req);
          sendJson(res, 401, { ok: false, error: "Invalid password" }, { "Cache-Control": "no-store" });
          return;
        }
        buckets.delete(key);
        const token = issueSession();
        sendJson(res, 200, { ok: true }, {
          "Set-Cookie": `${SESSION_COOKIE}=${token}; ${cookieFlags(req)}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
          "Cache-Control": "no-store",
        });
      });
      return;
    }

    if (normalizedUrl === "/api/auth/check" && req.method === "GET") {
      if (isAuthenticated(req)) {
        sendJson(res, 200, { ok: true, authenticated: true }, { "Cache-Control": "no-store" });
      } else {
        sendJson(res, 401, { ok: false, authenticated: false }, { "Cache-Control": "no-store" });
      }
      return;
    }

    if (normalizedUrl === "/api/auth/logout" && req.method === "POST") {
      const token = tokenOf(req);
      if (token) sessions.delete(token);
      sendJson(res, 200, { ok: true }, {
        "Set-Cookie": `${SESSION_COOKIE}=; ${cookieFlags(req)}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
        "Cache-Control": "no-store",
      });
      return;
    }

    if (lowerUrl.startsWith("/api")) {
      if (!isAuthenticated(req)) {
        sendJson(res, 401, { ok: false, error: "Access Denied: authentication required." }, {
          "Cache-Control": "no-store",
        });
        return;
      }
    }

    return next();
  };

  return middleware;
}

export default defineConfig(({ mode }) => {
  const dashboardDir = path.dirname(fileURLToPath(import.meta.url));
  const env = {
    ...loadEnv(mode, path.resolve(dashboardDir, ".."), ""),
    ...loadEnv(mode, dashboardDir, ""),
  };
  const dashboardHost = env.DASHBOARD_HOST || "127.0.0.1";
  const proxyTarget = env.DASHBOARD_PROXY_TARGET || "http://127.0.0.1:3456";
  const proxyAuthToken = env.API_AUTH_TOKEN || env.SIGNAL_SERVER_KEY;
  const dashboardPassword = env.DASHBOARD_PASSWORD || "";
  const proxyHeaders = proxyAuthToken
    ? { "x-api-key": proxyAuthToken }
    : undefined;
  const apiProxy = {
    "/api": {
      target: proxyTarget,
      changeOrigin: true,
      headers: proxyHeaders,
    },
  };
  const gate = createAuthGate(dashboardPassword);

  return {
    plugins: [
      react(),
      {
        name: "auth-gate",
        configureServer(server: any) {
          server.middlewares.use(gate);
        },
        configurePreviewServer(server: any) {
          server.middlewares.use(gate);
        },
      },
    ],
    server: {
      host: dashboardHost,
      port: 5173,
      strictPort: true,
      hmr: {
        overlay: false,
      },
      fs: {
        strict: true,
        deny: [
          ".env*",
          "**/.ssh/**",
          "**/.config/**",
          "**/*.kdbx",
          "**/*.pem",
          "**/*.key",
          "vite.config.*",
        ],
      },
      proxy: apiProxy,
    },
    preview: {
      host: dashboardHost,
      port: 5173,
      strictPort: true,
      proxy: apiProxy,
    },
  };
});
