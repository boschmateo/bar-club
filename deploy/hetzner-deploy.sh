#!/usr/bin/env bash
set -euo pipefail

# Deploy or update Bar Club on your Hetzner VPS (bare Node + systemd + Caddy).
# Usage:
#   ./deploy/hetzner-deploy.sh [ssh-host]
# Example:
#   ./deploy/hetzner-deploy.sh root@2.29.16.182

REMOTE_HOST="${1:-root@2.29.16.182}"
REMOTE_DIR="/opt/bar-club"

echo "==> Updating Bar Club on ${REMOTE_HOST}:${REMOTE_DIR}"

ssh "$REMOTE_HOST" bash -s -- "$REMOTE_DIR" <<'EOF'
set -euo pipefail
REMOTE_DIR="$1"
DB_FILE="$REMOTE_DIR/data/bar-club.sqlite"

if [ -f "$DB_FILE" ] && command -v sqlite3 >/dev/null 2>&1; then
  BEFORE_SESSIONS="$(sudo -u barclub sqlite3 "$DB_FILE" "SELECT COUNT(*) FROM sessions WHERE expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now');" 2>/dev/null || echo "unknown")"
  echo "==> Active sessions before deploy: ${BEFORE_SESSIONS}"
fi

# Note: data/ is gitignored; never run git clean here so SQLite data and sessions stay intact.
sudo -u barclub git -C "$REMOTE_DIR" fetch origin main
sudo -u barclub git -C "$REMOTE_DIR" reset --hard origin/main
sudo -u barclub bash -c "cd '$REMOTE_DIR' && npm ci && npm run build"

cp "$REMOTE_DIR/deploy/bar-club.service" /etc/systemd/system/bar-club.service
cp "$REMOTE_DIR/deploy/bar-club-backup.service" /etc/systemd/system/bar-club-backup.service
cp "$REMOTE_DIR/deploy/bar-club-backup.timer" /etc/systemd/system/bar-club-backup.timer
systemctl daemon-reload
systemctl restart bar-club

HEALTH_OK=0
for _ in $(seq 1 30); do
  if HEALTH_OUT="$(curl -sf http://127.0.0.1:3000/api/health 2>/dev/null)"; then
    echo "$HEALTH_OUT"
    HEALTH_OK=1
    break
  fi
  sleep 0.5
done

if [ "$HEALTH_OK" -ne 1 ]; then
  echo "ERROR: bar-club failed health check after restart" >&2
  journalctl -u bar-club -n 30 --no-pager >&2 || true
  exit 1
fi

if [ -f "$DB_FILE" ] && command -v sqlite3 >/dev/null 2>&1; then
  AFTER_SESSIONS="$(sudo -u barclub sqlite3 "$DB_FILE" "SELECT COUNT(*) FROM sessions WHERE expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now');" 2>/dev/null || echo "unknown")"
  echo "==> Active sessions after deploy:  ${AFTER_SESSIONS}"
fi
EOF

echo "==> Update complete."
