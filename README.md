# SPBarOffice

Office daily calisthenics board for **Morning (AM)**, **Afternoon (PM)**, and **Night** sets with personalized starting baselines, automatic Monday weekly progression, extensible exercises, **SQLite** persistence, and iPhone Home Screen web-app support.

## Stack

- **Frontend:** React 19 + TypeScript + Vite (built-in 60s dead-hang stopwatch, AM/PM split calendar, office wall matrix, workday-aware streaks).
- **Backend:** Zero-dependency Node HTTP server + built-in `node:sqlite` (WAL mode, `data/bar-club.sqlite`).
- **Auth:** `crypto.scryptSync` password hashing, `HttpOnly` + `Secure` session cookies stored hashed in SQLite, IP rate-limiting on login/register, first user becomes **Club Admin** (can configure an optional **Office Join Code**, edit rules, and reset forgotten coworker passwords).

## Local Development

```bash
npm install
npm run dev
```

- Web UI: `http://localhost:5173` (proxies `/api/*` to the SQLite backend on port `3001`).
- Optional sample data for local testing (4 demo accounts, password `barclub123`, admin `roger`):

```bash
npm run seed:demo
```

### Running in the Background (Detached / Agent-Safe)

Plain background jobs (e.g. `npm run dev &` or an agent shell tool backgrounding the process) are tied to the shell's process group and get killed as soon as the shell/agent turn exits, leaving `localhost:5173` unreachable. To keep both the API (`:3001`) and Vite (`:5173`) alive after the command finishes, spawn `scripts/dev.mjs` detached in its own session with closed stdio:

```bash
node -e '
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const out = fs.openSync("/tmp/bar-club-dev.log", "w");
const child = spawn("node", ["scripts/dev.mjs"], {
  cwd: process.cwd(),
  detached: true,
  stdio: ["ignore", out, out],
  env: { ...process.env, API_PORT: "3001" },
});
fs.writeFileSync("/tmp/bar-club-dev.pid", String(child.pid));
child.unref();
console.log("Started detached dev server, PID:", child.pid);
'
```

- **Logs:** `tail -f /tmp/bar-club-dev.log`
- **Verify:** `curl -sf http://127.0.0.1:5173/api/health`
- **Stop:** `kill -- -$(cat /tmp/bar-club-dev.pid) 2>/dev/null || kill $(cat /tmp/bar-club-dev.pid)`

## Production Build & Tests

```bash
npm test
npm run typecheck
npm run build
npm start
```

## Hetzner Production Architecture (No Docker)

- **Runtime:** System Node (`v22.22+` with built-in `node:sqlite`) running as unprivileged user `barclub` via sandboxed [deploy/bar-club.service](deploy/bar-club.service), bound strictly to `127.0.0.1:3000`.
- **HTTPS Reverse Proxy:** Caddy ([deploy/Caddyfile.example](deploy/Caddyfile.example)) terminates TLS 1.3 automatically with HSTS + security headers and proxies to `127.0.0.1:3000`.
- **Backups:** Daily online SQLite snapshots via [deploy/bar-club-backup.timer](deploy/bar-club-backup.timer) stored in `/opt/bar-club/backups/` (14-day retention).
- **Updates:** Push to `main`, then run:

```bash
./deploy/hetzner-deploy.sh root@2.29.16.182
```
