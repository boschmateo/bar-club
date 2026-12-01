# Bar Club

Office daily calisthenics board for **Morning (AM)** and **Afternoon (PM)** sets of **5× Pull-ups, 60s Dead Hang, and 10× Push-ups**, backed by **SQLite** with simple **username/password accounts** and hosted with bare **Node + `systemd` + Caddy** (zero Docker overhead).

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
- Optional sample data for local testing (5 demo accounts, password `barclub123`, admin `roger`):

```bash
npm run seed:demo
```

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
