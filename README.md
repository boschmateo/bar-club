# Bar Club

Office daily calisthenics board for **Morning (AM)** and **Afternoon (PM)** sets of **5× Pull-ups, 60s Dead Hang, and 10× Push-ups**, backed by **SQLite** with simple **username/password accounts** and ready to self-host on Hetzner.

## Stack

- **Frontend:** React 19 + TypeScript + Vite (Swiss timing-sheet light UI with built-in 60s dead-hang stopwatch, AM/PM split calendar, office wall matrix, and workday-aware streaks).
- **Backend:** Zero-dependency Node HTTP server + built-in `node:sqlite` (WAL mode, `data/bar-club.sqlite`).
- **Auth:** `crypto.scryptSync` password hashing, `HttpOnly` session cookies stored hashed in SQLite, IP rate-limiting on login/register, first user becomes **Club Admin** (can configure an optional **Office Join Code**, tweak rules, and reset forgotten coworker passwords).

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

Production runs as a single Node process on `PORT=3000` serving both `/api/*` and `dist/` with SQLite stored at `BAR_CLUB_DB_PATH` (default `./data/bar-club.sqlite`).

## Deploy to Hetzner VPS

One-command deploy script (supports Docker Compose automatically, or bare Node + `systemd`):

```bash
./deploy/hetzner-deploy.sh root@2.29.16.182
```

Or on the VPS directly with Docker Compose:

```bash
git clone https://github.com/boschmateo/bar-club.git /opt/bar-club
cd /opt/bar-club
BAR_CLUB_BIND=0.0.0.0:3000 docker compose up -d --build
```

To serve over HTTPS on a domain, keep `BAR_CLUB_BIND=127.0.0.1:3000`, set `COOKIE_SECURE=true`, and add [deploy/Caddyfile.example](deploy/Caddyfile.example) to `/etc/caddy/Caddyfile`.
