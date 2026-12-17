#!/bin/bash
# Build "Trợ lý.app" (cửa sổ riêng + chấm trên thanh menu) và cài vào /Applications.
# App chỉ là vỏ: cổng vẫn chạy nền bằng launchd (scripts/install-service.sh).
# Chạy lại khi sửa macos/ZaloCaNhan.swift. Sửa src/ thì dùng menu ● → "Cập nhật bản chạy".
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC_DIR="$(cd "$HERE/.." && pwd)"
NAME="Trợ lý"
BUILD="$HERE/build"
APP="$BUILD/$NAME.app"
DEST="${DEST:-/Applications}"

rm -rf "$BUILD"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

echo "→ biên dịch"
swiftc -O -target arm64-apple-macos13.0 \
  -framework ScreenCaptureKit -framework AVFoundation -framework CoreMedia -framework Carbon \
  -o "$APP/Contents/MacOS/ZaloCaNhan" "$HERE/ZaloCaNhan.swift" "$HERE/CallRecorder.swift"

echo "→ icon"
swift "$HERE/make-icon.swift" "$HERE/AppIcon.png" >/dev/null
ICONSET="$BUILD/AppIcon.iconset"
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$HERE/AppIcon.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) "$HERE/AppIcon.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>vn.personal.tro-ly</string>
  <key>CFBundleExecutable</key><string>ZaloCaNhan</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$(node -p "require('$SRC_DIR/package.json').version")</string>
  <key>CFBundleVersion</key><string>$(date +%Y%m%d%H%M)</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>Trợ lý ghi âm giọng của bạn trong cuộc gọi Zalo/Meet để tự gỡ băng và ghi chú khách hàng.</string>
  <key>NSScreenCaptureUsageDescription</key><string>Trợ lý thu âm thanh đầu dây bên kia (Khách) trong cuộc gọi trên Mac để tự gỡ băng 2 chiều.</string>
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>ZaloSourceDir</key><string>$SRC_DIR</string>
</dict>
</plist>
PLIST

echo "→ ký ad-hoc"
codesign --force --deep -s - "$APP"

echo "→ cài vào $DEST"
osascript -e "tell application \"$NAME\" to quit" >/dev/null 2>&1 || true
rm -rf "$DEST/$NAME.app"
cp -R "$APP" "$DEST/"
echo "✓ $DEST/$NAME.app — mở bằng: open \"$DEST/$NAME.app\""
