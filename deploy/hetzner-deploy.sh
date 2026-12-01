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

sudo -u barclub git -C "$REMOTE_DIR" fetch origin main
sudo -u barclub git -C "$REMOTE_DIR" reset --hard origin/main
sudo -u barclub bash -c "cd '$REMOTE_DIR' && npm ci && npm run build"

cp "$REMOTE_DIR/deploy/bar-club.service" /etc/systemd/system/bar-club.service
cp "$REMOTE_DIR/deploy/bar-club-backup.service" /etc/systemd/system/bar-club-backup.service
cp "$REMOTE_DIR/deploy/bar-club-backup.timer" /etc/systemd/system/bar-club-backup.timer
systemctl daemon-reload
systemctl restart bar-club
sleep 2
curl -sf http://127.0.0.1:3000/api/health && echo ""
EOF

echo "==> Update complete."
