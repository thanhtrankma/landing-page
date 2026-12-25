#!/usr/bin/env bash
# Chuyển dữ liệu + ảnh từ Supabase sang PostgreSQL/ổ đĩa trên VPS (chạy lại được; chỉ ĐỌC Supabase).
#   deploy/migrate.sh --dry-run    # chỉ đếm, không ghi
#   deploy/migrate.sh
# Cần deploy/.env.supabase.local (SUPABASE_URL, SUPABASE_SECRET_KEY) và đã chạy deploy.sh ít nhất một lần
# (mã nguồn, database, thư mục ảnh đã có trên máy chủ). Tệp khóa Supabase bị xóa khỏi máy chủ sau khi chạy.
set -euo pipefail
HOST=${HOST:-quantri@165.99.17.33}
NAME=superlanding
UIDGID=1001:1001
REMOTE_DIR=${REMOTE_DIR:-/home/quantri/$NAME}
HERE=$(cd "$(dirname "$0")/.." && pwd)
SRC=$HERE/deploy/.env.supabase.local
grep -qE '^SUPABASE_SECRET_KEY=.+' "$SRC" || { echo "Thiếu SUPABASE_URL/SUPABASE_SECRET_KEY trong deploy/.env.supabase.local"; exit 1; }

rsync -az "$HERE/scripts/" "$HOST:$REMOTE_DIR/scripts/"
rsync -az "$HERE/db/" "$HOST:$REMOTE_DIR/db/"
ssh "$HOST" "umask 077; cat > $REMOTE_DIR/deploy/.env.supabase" < "$SRC"
ssh "$HOST" "bash -s -- $(printf '%q ' "$REMOTE_DIR" "$NAME" "$UIDGID" "$@")" <<'REMOTE'
set -euo pipefail
REMOTE_DIR=$1 NAME=$2 UIDGID=$3; shift 3
trap 'rm -f "$REMOTE_DIR/deploy/.env.supabase"' EXIT
PGVER=$(sed -nE 's/.*"postgres": *"([^"]+)".*/\1/p' "$REMOTE_DIR/package.json")
docker run --rm --network apps-db --user "$UIDGID" -e HOME=/tmp \
  --env-file ~/apps-db/secrets/$NAME.env --env-file "$REMOTE_DIR/deploy/.env.supabase" -e MEDIA_DIR=/data/media \
  -v "$REMOTE_DIR":/src:ro -v ~/apps-data/$NAME/media:/data/media \
  node:24-alpine sh -c "mkdir -p /tmp/w && cp -r /src/scripts /src/db /tmp/w/ && cd /tmp/w && echo '{\"type\":\"module\"}' > package.json && npm i --silent --no-audit --no-fund postgres@'$PGVER' && node scripts/migrate-from-supabase.mjs $*" </dev/null
REMOTE
