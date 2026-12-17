#!/bin/zsh
# Mở Trợ lý khách trên trình duyệt. Icon "Zalo cá nhân" trên Desktop gọi script này.
#
# Đã cài chạy nền (scripts/install-service.sh) thì app nằm ở ~/zalo-ca-nhan và do
# launchd giữ: script chỉ đánh thức nó nếu đang tắt rồi mở trang. Chưa cài thì chạy
# thẳng từ thư mục mã nguồn.
set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:/usr/bin:/bin"
LABEL="vn.personal.zalo-gateway"
RUNTIME="$HOME/zalo-ca-nhan"
SRC="${0:A:h}/.."

if [ -f "$HOME/Library/LaunchAgents/$LABEL.plist" ] && [ -f "$RUNTIME/.env" ]; then
  DIR="$RUNTIME"
else
  DIR="$SRC"
fi
cd "$DIR" || exit 1

PORT=$(grep -E '^PORT=' .env | tail -1 | cut -d= -f2-)
TOKEN=$(grep -E '^GATEWAY_TOKEN=' .env | tail -1 | cut -d= -f2-)
PORT=${PORT:-8788}
URL="http://127.0.0.1:$PORT"

if ! curl -sf "$URL/healthz" >/dev/null; then
  pg_isready -q || brew services start postgresql@16 >/dev/null 2>&1
  for i in {1..20}; do pg_isready -q && break; sleep 0.5; done
  if [ "$DIR" = "$RUNTIME" ]; then
    launchctl kickstart -k "gui/$(id -u)/$LABEL" >/dev/null 2>&1
  else
    nohup node --env-file-if-exists=.env src/index.ts >> data/gateway.out.log 2>&1 &
  fi
  for i in {1..40}; do curl -sf "$URL/healthz" >/dev/null && break; sleep 0.5; done
fi

if curl -sf "$URL/healthz" >/dev/null; then
  [ "${NO_OPEN:-}" = 1 ] || open "$URL/?token=$TOKEN"
else
  osascript -e "display alert \"Trợ lý khách không khởi động được\" message \"Xem log trong $DIR/logs hoặc $DIR/data/gateway.out.log\""
fi
