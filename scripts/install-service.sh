#!/bin/bash
# Cài cổng Zalo cá nhân thành launchd agent — tự chạy khi đăng nhập, tự bật lại khi chết.
#
# VÌ SAO PHẢI COPY RA NGOÀI REPO. Cổng giữ phiên đăng nhập Zalo trong `data/`.
# Chạy thẳng từ thư mục mã nguồn nghĩa là: dọn dẹp, đổi nhánh git, hay xoá nhầm
# thư mục là mất phiên (phải quét QR lại). Nên phần CHẠY nằm ở $RUNTIME, còn thư
# mục này vẫn là nguồn của mã nguồn.
#
# Chạy lại script này sau mỗi lần cập nhật mã: nó copy đè src + deps, GIỮ NGUYÊN
# `data/`, `.env` và `ai-context.md`.
set -euo pipefail

LABEL="vn.personal.zalo-gateway"
RUNTIME="$HOME/zalo-ca-nhan"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
APP="$(cd "$(dirname "$0")/.." && pwd)"
# App Mac (mở từ Dock/Finder) chạy script với PATH tối giản, không có node/Homebrew.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
NODE="$(command -v node || true)"

if [ -z "$NODE" ]; then echo "Không tìm thấy node trên PATH."; exit 1; fi

echo "→ dừng mọi bản đang chạy (Zalo chỉ cho MỘT listener/tài khoản)"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
# Tắt theo CỔNG chứ không theo tên: `npm start` chạy với dòng lệnh không có đường dẫn,
# còn tên thư mục "Chat Zalo Cá nhân" lại trùng với cả trình soạn thảo đang mở nó.
# Không đụng tới cổng TRYOH (vn.tryoh.zalo-gateway) nếu nó chạy ở cổng khác.
PORT="$(grep -hE '^PORT=' "$APP/.env" "$RUNTIME/.env" 2>/dev/null | tail -1 | cut -d= -f2 || true)"
PORT="${PORT:-8788}"
for pid in $(lsof -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null); do
  if ps -o command= -p "$pid" | grep -q 'src/index.ts'; then kill "$pid" 2>/dev/null || true; fi
done
sleep 1

echo "→ đồng bộ mã sang $RUNTIME"
mkdir -p "$RUNTIME/logs"
rsync -a --delete "$APP/src/" "$RUNTIME/src/"
rsync -a --delete "$APP/scripts/" "$RUNTIME/scripts/"
rsync -a --delete "$APP/node_modules/" "$RUNTIME/node_modules/"
cp "$APP/package.json" "$APP/tsconfig.json" "$RUNTIME/"
[ -f "$APP/.env.example" ] && cp "$APP/.env.example" "$RUNTIME/"
# THAY-DOI.md: app Mac so bản này với mã nguồn để biết có gì mới chưa cập nhật.
[ -f "$APP/THAY-DOI.md" ] && cp "$APP/THAY-DOI.md" "$RUNTIME/"
[ -f "$APP/ai-context.example.md" ] && cp "$APP/ai-context.example.md" "$RUNTIME/"

# data/ và .env là thứ KHÔNG được đè: một cái là phiên đăng nhập, một cái là bí mật.
# ai-context.md cũng vậy — sửa kiến thức AI ở bản trong $RUNTIME, hoặc xoá nó đi
# để lần cài sau chép lại từ thư mục mã nguồn.
if [ ! -f "$RUNTIME/ai-context.md" ] && [ -f "$APP/ai-context.md" ]; then
  cp "$APP/ai-context.md" "$RUNTIME/ai-context.md"
fi
# config/ (danh sách mục tiêu, từ khoá, nhóm Facebook) có thể được sửa ở bản chạy thật.
# config/.ban-goc/ giữ bản đã chép lần trước: file runtime còn y như bản đó (không ai sửa)
# thì chép bản mới đè lên; đã bị sửa tay thì giữ nguyên và báo để gộp tay.
mkdir -p "$RUNTIME/config/.ban-goc"
for f in "$APP"/config/*; do
  b="$(basename "$f")"; dst="$RUNTIME/config/$b"; base="$RUNTIME/config/.ban-goc/$b"
  if [ ! -e "$dst" ] || cmp -s "$f" "$dst" || { [ -e "$base" ] && cmp -s "$base" "$dst"; }; then
    cp "$f" "$dst"; cp "$f" "$base"
  else
    echo "⚠️  config/$b ở bản chạy đã sửa tay — giữ nguyên, không chép bản mới. So: diff '$dst' '$f'"
  fi
done
if [ ! -f "$RUNTIME/.env" ] && [ -f "$APP/.env" ]; then
  echo "→ chuyển .env sang runtime (lần đầu)"
  cp "$APP/.env" "$RUNTIME/.env"; chmod 600 "$RUNTIME/.env"
fi
if [ ! -d "$RUNTIME/data" ] && [ -d "$APP/data" ]; then
  echo "→ chuyển phiên đăng nhập sang runtime (lần đầu, khỏi quét QR lại)"
  cp -R "$APP/data" "$RUNTIME/data"; chmod 700 "$RUNTIME/data"; chmod 600 "$RUNTIME/data/"* 2>/dev/null || true
fi
if [ ! -f "$RUNTIME/.env" ]; then
  echo "⚠️  Chưa có $RUNTIME/.env — copy từ .env.example rồi điền GATEWAY_TOKEN (+ ANTHROPIC_API_KEY nếu dùng AI)."; exit 1
fi

echo "→ viết $PLIST"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>--env-file-if-exists=.env</string>
    <string>src/index.ts</string>
  </array>
  <key>WorkingDirectory</key><string>$RUNTIME</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$RUNTIME/logs/gateway.log</string>
  <key>StandardErrorPath</key><string>$RUNTIME/logs/gateway.err.log</string>
</dict>
</plist>
PLISTEOF

echo "→ nạp service"
launchctl bootstrap "gui/$(id -u)" "$PLIST"
launchctl enable "gui/$(id -u)/$LABEL"
sleep 3

echo
echo "✓ đã cài. Kiểm tra:"
echo "    launchctl print gui/$(id -u)/$LABEL | grep -E 'state|pid'"
echo "    tail -f $RUNTIME/logs/gateway.log"
echo "  Gỡ:  launchctl bootout gui/$(id -u)/$LABEL && rm $PLIST"
