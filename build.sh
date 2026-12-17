#!/bin/zsh
# Tests, builds and installs Work Clock to ~/Applications. Your logged time is stored elsewhere and is not touched.
set -euo pipefail
cd "$(dirname "$0")"
/usr/bin/python3 -B -W ignore -m unittest discover -s tests
[[ -d web/node_modules ]] || (cd web && npm install --no-fund --no-audit)
(cd web && npm run build)

APP="build/Work Clock.app"
RES="$APP/Contents/Resources"
mkdir -p "$APP/Contents/MacOS" "$RES/server" "$RES/web" build/AppIcon.iconset
rsync -a --delete --exclude __pycache__ server/ "$RES/server/"
rsync -a --delete web/dist/ "$RES/web/"
cp mac/Info.plist "$APP/Contents/Info.plist"
if [[ ! -f build/AppIcon.icns ]]; then
  swift mac/icon.swift build/icon.png
  for s in 16 32 128 256 512; do
    sips -z $s $s build/icon.png --out build/AppIcon.iconset/icon_${s}x${s}.png >/dev/null
    sips -z $((s*2)) $((s*2)) build/icon.png --out build/AppIcon.iconset/icon_${s}x${s}@2x.png >/dev/null
  done
  iconutil -c icns build/AppIcon.iconset -o build/AppIcon.icns
fi
cp build/AppIcon.icns "$RES/AppIcon.icns"
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macosx14.0" mac/WorkClock.swift -o "$APP/Contents/MacOS/WorkClock"
xattr -cr "$APP"
codesign --force --sign - "$APP"
[[ "${1:-}" == "--no-install" ]] && { echo "Built $APP"; exit 0; }

DEST="$HOME/Applications/Work Clock.app"
mkdir -p "$HOME/Applications"
pkill -x WorkClock && sleep 2 || true
rsync -a --delete "$APP/" "$DEST/"
open "$DEST"
echo "Installed and opened $DEST"
