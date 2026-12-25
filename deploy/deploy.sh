#!/usr/bin/env bash
# Đưa superlanding lên VPS 165.99.17.33 (Caddy của phần mềm giao việc + PostgreSQL apps-db).
#   deploy/deploy.sh
#   SITE_ADDRESS="a.vn, www.a.vn" deploy/deploy.sh
# Cần deploy/.env (biến môi trường production, không commit; DATABASE_URL và MEDIA_DIR do máy chủ cấp).
# Lần đầu trên máy chủ: ~/apps-db/create-app-db.sh superlanding (xem vps-apps/).
set -euo pipefail

HOST=${HOST:-quantri@165.99.17.33}
NAME=superlanding
REMOTE_DIR=${REMOTE_DIR:-/home/quantri/$NAME}
TM_DIR=/opt/task-manager/infra
SITE_ADDRESS=${SITE_ADDRESS:-superlanding.vn, www.superlanding.vn}
# Tên miền chỉ chuyển hướng 301 sang tên chính (để trống nếu không có)
REDIRECT_FROM=${REDIRECT_FROM-}
HERE=$(cd "$(dirname "$0")/.." && pwd)

[ -f "$HERE/deploy/.env" ] || { echo "Thiếu deploy/.env"; exit 1; }

echo "==> Gửi mã nguồn lên $HOST:$REMOTE_DIR"
rsync -az --delete \
  --exclude node_modules --exclude .next --exclude .git --exclude .claude --exclude .vercel \
  --exclude .data --exclude .local-data --exclude '.env*' --exclude 'deploy/.env' --exclude .DS_Store \
  "$HERE/" "$HOST:$REMOTE_DIR/"
# Biến môi trường: chỉ chủ tài khoản đọc được
ssh "$HOST" "umask 077; cat > $REMOTE_DIR/deploy/.env" < "$HERE/deploy/.env"

echo "==> Build và chạy trên máy chủ (SITE_ADDRESS=$SITE_ADDRESS)"
# printf %q: tên miền có dấu phẩy/khoảng trắng phải đi qua ssh thành đúng một đối số
ssh "$HOST" "SKIP_CADDY=${SKIP_CADDY:-} bash -s -- $(printf '%q ' "$REMOTE_DIR" "$TM_DIR" "$SITE_ADDRESS" "$NAME" "$REDIRECT_FROM")" <<'REMOTE'
set -euo pipefail
REMOTE_DIR=$1 TM_DIR=$2 SITE_ADDRESS=$3 NAME=$4 REDIRECT_FROM=${5:-}
[ -s ~/apps-db/secrets/$NAME.env ] || ~/apps-db/create-app-db.sh "$NAME"

# Thư mục ảnh tải lên, thuộc user trong container
mkdir -p ~/apps-data/$NAME/media
docker run --rm -v ~/apps-data/$NAME/media:/d alpine chown 1001:1001 /d </dev/null

# Lược đồ CSDL (idempotent) – chạy bằng role của dự án
if [ -f "$REMOTE_DIR/db/schema.sql" ]; then
  docker compose -f ~/apps-db/docker-compose.yml exec -T db psql -q -v ON_ERROR_STOP=1 -U "$NAME" -d "$NAME" < "$REMOTE_DIR/db/schema.sql"
  echo "Đã áp lược đồ db/schema.sql"
fi

cd "$REMOTE_DIR/deploy"
docker compose build </dev/null
docker compose up -d </dev/null
for i in $(seq 1 45); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' $NAME-app-1 </dev/null)" = healthy ] && break
  sleep 2
done
docker inspect -f "$NAME: {{.State.Health.Status}}" $NAME-app-1 </dev/null

if [ "${SKIP_CADDY:-}" != 1 ]; then
  sed "s/__SITE_ADDRESS__/$SITE_ADDRESS/" site.caddy.tmpl > "$TM_DIR/sites/$NAME.caddy"
  if [ -n "$REDIRECT_FROM" ]; then
    printf '\n%s {\n\tredir https://%s{uri} permanent\n}\n' "$REDIRECT_FROM" "$SITE_ADDRESS" >> "$TM_DIR/sites/$NAME.caddy"
  fi
  cd "$TM_DIR"
  docker compose exec -T web caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile </dev/null
  docker compose exec -T web caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile </dev/null
  echo "Caddy đã nạp khối site $SITE_ADDRESS"
fi
docker image prune -f </dev/null >/dev/null
REMOTE
echo "==> Xong: $SITE_ADDRESS"
