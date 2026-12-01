#!/usr/bin/env bash
set -euo pipefail

# Deploy or update Bar Club on your Hetzner VPS.
# Usage:
#   ./deploy/hetzner-deploy.sh [ssh-host] [repo-url]
# Example:
#   ./deploy/hetzner-deploy.sh root@2.29.16.182 https://github.com/boschmateo/bar-club.git

REMOTE_HOST="${1:-root@2.29.16.182}"
REPO_URL="${2:-$(git config --get remote.origin.url)}"
REMOTE_DIR="${REMOTE_DIR:-/opt/bar-club}"
PUBLIC_BIND="${BAR_CLUB_BIND:-0.0.0.0:3000}"

if [[ -z "$REPO_URL" ]]; then
  echo "Error: pass the git repository URL as argument 2 or configure remote.origin.url." >&2
  exit 1
fi

echo "==> Deploying Bar Club to ${REMOTE_HOST}:${REMOTE_DIR} from ${REPO_URL}"

ssh "$REMOTE_HOST" bash -s -- "$REPO_URL" "$REMOTE_DIR" "$PUBLIC_BIND" <<'EOF'
set -euo pipefail
REPO_URL="$1"
REMOTE_DIR="$2"
PUBLIC_BIND="$3"

mkdir -p "$(dirname "$REMOTE_DIR")"
if [[ -d "$REMOTE_DIR/.git" ]]; then
  git -C "$REMOTE_DIR" fetch origin main
  git -C "$REMOTE_DIR" reset --hard origin/main
else
  git clone "$REPO_URL" "$REMOTE_DIR"
fi

cd "$REMOTE_DIR"
mkdir -p data

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  echo "==> Starting with Docker Compose (bind: ${PUBLIC_BIND})"
  BAR_CLUB_BIND="$PUBLIC_BIND" docker compose up -d --build
  sleep 2
  curl -sf http://127.0.0.1:3000/api/health && echo ""
else
  echo "==> Docker not found; installing with Node + systemd"
  if ! command -v node >/dev/null 2>&1; then
    echo "Error: Install Docker or Node >= 22.13 on the Hetzner server first." >&2
    exit 1
  fi
  npm ci
  npm run build
  cp deploy/bar-club.service /etc/systemd/system/bar-club.service
  systemctl daemon-reload
  systemctl enable --now bar-club
  systemctl restart bar-club
  sleep 2
  curl -sf http://127.0.0.1:3000/api/health && echo ""
fi
EOF

echo "==> Deployment complete."
