#!/usr/bin/env bash
# Interact with Glass Government.app running on Apple Silicon macOS ("Designed for iPad").
#
#   tools/mac-ipad-app.sh status              check install, PID, and main window bounds
#   tools/mac-ipad-app.sh launch              open and focus Glass Government.app
#   tools/mac-ipad-app.sh shot [file.png]     capture the main app window
#   tools/mac-ipad-app.sh tap <x> <y>         click at (x, y) relative to the window top-left
#   tools/mac-ipad-app.sh type "<text>"       type text into the focused input
#   tools/mac-ipad-app.sh scroll down|up      scroll the center of the app window
#   tools/mac-ipad-app.sh info                inspect Info.plist version, build, and device family
set -euo pipefail

APP_PATH="/Applications/Glass Government.app"
APP_NAME="Glass Government"
PROC_NAME="GlassGovernment"
CMD="${1:-status}"
shift || true

window_info_json() {
  osascript -l JavaScript -e '
ObjC.import("Cocoa");
ObjC.import("CoreGraphics");
const arr = $.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, $.kCGNullWindowID);
const wins = ObjC.deepUnwrap(ObjC.castRefToObject(arr)) || [];
const match = wins
  .filter(w => {
    const owner = String(w.kCGWindowOwnerName || "");
    const b = w.kCGWindowBounds || {};
    return (owner === "Glass Government" || owner === "GlassGovernment") && w.kCGWindowLayer === 0 && (b.Width || 0) > 200;
  })
  .sort((a, b) => (b.kCGWindowBounds.Width * b.kCGWindowBounds.Height) - (a.kCGWindowBounds.Width * a.kCGWindowBounds.Height))[0];
JSON.stringify(match ? {
  id: match.kCGWindowNumber,
  pid: match.kCGWindowOwnerPID,
  bounds: match.kCGWindowBounds,
  owner: match.kCGWindowOwnerName
} : null);
'
}

case "$CMD" in
  info)
    [ -d "$APP_PATH" ] || { echo "Not installed at $APP_PATH" >&2; exit 1; }
    plutil -p "$APP_PATH/Wrapper/GlassGovernment.app/Info.plist" | grep -E "CFBundleShortVersionString|CFBundleVersion|UIDeviceFamily|MinimumOSVersion" -A 3
    ;;
  status)
    [ -d "$APP_PATH" ] && echo "installed: $APP_PATH" || echo "installed: no"
    pgrep -fl "$PROC_NAME" || echo "running: no"
    echo "window: $(window_info_json)"
    ;;
  launch)
    open -a "$APP_PATH"
    sleep 1
    osascript -e "tell application \"$APP_NAME\" to activate" >/dev/null 2>&1 || true
    echo "window: $(window_info_json)"
    ;;
  shot)
    OUT="${1:-/tmp/gg-mac-ipad.png}"
    INFO="$(window_info_json)"
    [ "$INFO" != "null" ] || { echo "No visible Glass Government window found. Run 'launch' first." >&2; exit 1; }
    WIN_ID="$(node -e "const d=$INFO; console.log(d.id);")"
    RECT="$(node -e "const b=$INFO.bounds; console.log([b.X, b.Y, b.Width, b.Height].join(','));")"
    if ! screencapture -x -o -l "$WIN_ID" "$OUT" 2>/dev/null; then
      screencapture -x -o -R "$RECT" "$OUT" || {
        echo "screencapture failed (grant Screen Recording permission to your terminal in System Settings -> Privacy & Security -> Screen Recording)." >&2
        exit 1
      }
    fi
    echo "saved: $OUT"
    ;;
  tap)
    RX="${1:?usage: tap <x> <y>}"
    RY="${2:?usage: tap <x> <y>}"
    osascript -e "tell application \"$APP_NAME\" to activate" >/dev/null 2>&1 || true
    INFO="$(window_info_json)"
    [ "$INFO" != "null" ] || { echo "No visible Glass Government window found." >&2; exit 1; }
    osascript -l JavaScript -e "
ObjC.import(\"CoreGraphics\");
const info = $INFO;
const x = info.bounds.X + Number($RX);
const y = info.bounds.Y + Number($RY);
const pt = $.CGPointMake(x, y);
const move = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, pt, $.kCGMouseButtonLeft);
const down = $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseDown, pt, $.kCGMouseButtonLeft);
const up = $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseUp, pt, $.kCGMouseButtonLeft);
$.CGEventPost($.kCGHIDEventTap, move);
$.CGEventPost($.kCGHIDEventTap, down);
$.CGEventPost($.kCGHIDEventTap, up);
JSON.stringify({ clicked: { x, y } });
"
    ;;
  type)
    TEXT="${1:?usage: type \"<text>\"}"
    osascript -e "tell application \"$APP_NAME\" to activate" >/dev/null 2>&1 || true
    osascript -e "tell application \"System Events\" to keystroke $(printf '%s' "$TEXT" | node -e "const fs=require('fs'); console.log(JSON.stringify(fs.readFileSync(0,'utf8')))")"
    ;;
  scroll)
    DIR="${1:-down}"
    DELTA="-8"
    [ "$DIR" = "up" ] && DELTA="8"
    INFO="$(window_info_json)"
    [ "$INFO" != "null" ] || { echo "No visible Glass Government window found." >&2; exit 1; }
    osascript -l JavaScript -e "
ObjC.import(\"CoreGraphics\");
const info = $INFO;
const x = info.bounds.X + info.bounds.Width / 2;
const y = info.bounds.Y + info.bounds.Height / 2;
const move = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, $.CGPointMake(x, y), $.kCGMouseButtonLeft);
$.CGEventPost($.kCGHIDEventTap, move);
const ev = $.CGEventCreateScrollWheelEvent(null, $.kCGScrollEventUnitLine, 1, Number($DELTA));
$.CGEventPost($.kCGHIDEventTap, ev);
"
    ;;
  *)
    echo "Unknown command: $CMD" >&2
    exit 2
    ;;
esac
