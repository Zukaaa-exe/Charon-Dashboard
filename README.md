# Lumyn Dashboard

A standalone React dashboard for monitoring and controlling a compatible
Charon trading-agent API.

The repository contains **only the browser dashboard**. It does not contain the
Charon bot, private strategy implementation, database, wallet, API credentials,
or production trading records.

> [!IMPORTANT]
> The built-in demo uses synthetic data and performs no wallet, network, or
> trading operation.

## Features

- Overview, paper-account performance, equity, and strategy status
- Open-position monitoring and synthetic PnL-card export
- Searchable trade history and trade notes
- Signal stream and decision analysis
- Token, deployer, pair, and wallet-cluster protection lists
- Learning-review workflow
- Runtime diagnostics and settings
- Responsive glassmorphism interface
- Fully local demo mode
- Optional integration with a compatible API

## Requirements

- Node.js `20.19.0+`, or Node.js `22.12.0+`
- npm `10+`
- A modern browser

The required Node version is recorded in `.nvmrc`. If you use `nvm`:

```bash
nvm install
nvm use
```

## Quick start: standalone demo

The demo is the safest and fastest way to explore every page. All displayed
wallet-like addresses, positions, signals, balances, and logs are synthetic.

```bash
git clone https://github.com/Zukaaa-exe/Charon-Dashboard.git
cd Charon-Dashboard
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>.

`npm run dev` automatically uses `.env.demo` and the in-browser mock API.
Changes made through the demo controls live only in the current browser tab and
are discarded after a reload.

## Connect a real API

Real mode requires a separately operated API that implements the contract
described below. The backend is intentionally not included in this repository.

1. Create your local environment file:

   ```bash
   cp .env.example .env
   ```

2. Keep demo mode disabled:

   ```env
   VITE_DEMO_MODE=false
   ```

3. Choose one connection pattern.

### Recommended: same-origin development proxy

Leave `VITE_API_BASE` empty and point the private Vite proxy at the API:

```env
VITE_API_BASE=
DASHBOARD_PROXY_TARGET=http://127.0.0.1:3456
```

Then run:

```bash
npm run dev:api
```

Open <http://127.0.0.1:5173>.

### Direct API URL

For a trusted local or private-network API:

```env
VITE_API_BASE=http://127.0.0.1:3456
DASHBOARD_PROXY_TARGET=http://127.0.0.1:3456
```

The API must allow requests from the dashboard origin.

> [!CAUTION]
> Every `VITE_*` value is compiled into browser code. Never store an API key,
> token, password, seed phrase, wallet private key, or private RPC credential in
> a `VITE_*` variable.

## Available scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the dashboard on the configured network interface |
| `npm run dev:api` | Start the dashboard connected to a compatible API |
| `npm run typecheck` | Run TypeScript checks |
| `npm run build:demo` | Build a deployable synthetic demo |
| `npm run build` | Build the real-API dashboard |
| `npm run preview` | Preview the most recent production build |

Development and preview bind to `0.0.0.0` by default so this private server can
be reached through its network address. Set `DASHBOARD_HOST=127.0.0.1` when a
local reverse proxy is available and direct network access is not required.

## Build and deploy

### Public demo

```bash
npm ci
npm run build:demo
npm run preview
```

The deployable static files are written to `dist/`. You can host that directory
on a static host. Demo builds contain only synthetic data.

### Real API build

```bash
npm ci
cp .env.example .env
# Edit .env for your private API.
npm run build
npm run preview
```

The application uses hash-based navigation, so ordinary static hosting works
without server-side route rewriting.

## Security boundary for real deployments

This dashboard includes state-changing controls, including:

- pause, resume, and panic actions
- paper-account reset
- position close and TP/SL updates
- settings changes
- blacklist changes
- learning and diagnostic actions

The dashboard is **not** an authentication system. Do not expose an
unauthenticated compatible API to the public internet.

Use at least one of these boundaries:

- loopback access through an SSH tunnel
- a private VPN such as WireGuard or Tailscale
- an authenticated reverse proxy on the same origin
- an API gateway that enforces authorization server-side

Browser-side secrets are not protection. Static JavaScript can always be read
by the person loading it.

## Compatible API contract

The frontend accepts either a raw JSON response or an envelope:

```json
{
  "ok": true,
  "data": {}
}
```

Errors may use:

```json
{
  "ok": false,
  "error": "Human-readable error"
}
```

Main read endpoints:

| Method | Endpoint |
| --- | --- |
| `GET` | `/api/health` |
| `GET` | `/api/charon/status` |
| `GET` | `/api/charon/paper/positions` |
| `GET` | `/api/charon/paper/summary` |
| `GET` | `/api/charon/paper/progress` |
| `GET` | `/api/charon/paper/account` |
| `GET` | `/api/charon/paper/equity` |
| `GET` | `/api/charon/signals` |
| `GET` | `/api/charon/decisions` |
| `GET` | `/api/charon/runtime-logs` |
| `GET` | `/api/charon/blacklist` |
| `GET` | `/api/charon/settings` |
| `GET` | `/api/market/sol-price` |
| `GET` | `/api/learning/lessons` |
| `GET` | `/api/learning/history` |
| `GET` | `/api/learning/preview` |
| `GET` | `/api/doctor/report` |

State-changing endpoint groups:

| Methods | Endpoint group |
| --- | --- |
| `POST` | `/api/charon/actions/*` |
| `POST` / `DELETE` | `/api/charon/blacklist/*` |
| `PATCH` | `/api/charon/settings` |
| `POST` | `/api/charon/settings/reset` |
| `PATCH` | `/api/charon/paper/history/:id/note` |
| `POST` | `/api/charon/paper/reset` |
| `POST` | `/api/learning/*` |
| `POST` | `/api/doctor/real` |
| `POST` | `/api/actions` |

The authoritative request and response types are in
`src/lib/dashboardClient.ts`.

## Project structure

```text
.
├── .github/workflows/ci.yml
├── src/
│   ├── assets/
│   ├── components/
│   ├── lib/
│   │   ├── dashboardClient.ts
│   │   ├── data.tsx
│   │   └── mockDashboardApi.ts
│   ├── pages/
│   ├── App.tsx
│   ├── main.tsx
│   └── styles.css
├── .env.demo
├── .env.example
├── LICENSE
├── SECURITY.md
├── package.json
└── vite.config.ts
```

## Privacy notes

- `.env*` files are ignored except the documented safe examples.
- Database, log, archive, key, certificate, backup, and build files are ignored.
- Demo values are generated and contain no real trading history.
- Real-mode critical data may be cached temporarily in browser
  `sessionStorage`. Closing the tab clears that session.
- Do not attach real database files, screenshots, logs, or PnL exports to public
  GitHub issues.

## Troubleshooting

### `npm ci` rejects the Node version

Install a supported Node release:

```bash
nvm install
nvm use
npm ci
```

### Demo page says the API is unavailable

Confirm that you started it with:

```bash
npm run dev
```

The `dev` script explicitly loads `.env.demo`, which enables the in-browser
synthetic API.

### Real API does not connect

- Confirm the API is listening on the configured address.
- Check `DASHBOARD_PROXY_TARGET` when using `npm run dev:api`.
- Check browser CORS errors when using a direct `VITE_API_BASE`.
- Do not expose the API publicly as a shortcut.

### Port `5173` is already in use

The development server uses a strict port to avoid connecting to the wrong
process. Stop the existing process, then run the command again.

## License

Released under the [MIT License](LICENSE).

Copyright (c) 2026 Zukaaa-exe.
