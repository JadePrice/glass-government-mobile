#!/usr/bin/env bash
# Headless Android emulator for testing the app on a Linux build host.
# How-to and agent workflow: docs/ANDROID_EMULATOR.md.
#
#   tools/android-emulator.sh setup            one-time: install SDK packages, create the AVD
#   tools/android-emulator.sh up               boot emulator + Metro, launch the app
#   tools/android-emulator.sh down             stop both
#   tools/android-emulator.sh status           devices, processes, Metro
#   tools/android-emulator.sh install <apk>    install a debug APK (CI artifact) and keep it in the boot snapshot
#   tools/android-emulator.sh restart-metro    pick up new commits (Metro does not watch files here)
#   tools/android-emulator.sh shot [file.png]  screenshot
#   tools/android-emulator.sh labels           list on-screen text and accessibility labels
#   tools/android-emulator.sh nodes            the same with each element's center: "x y<TAB>text<TAB>label"
#   tools/android-emulator.sh tap "<label>"    tap the first element whose text or label matches exactly
#   tools/android-emulator.sh back             Android back button (on Library it leaves the app)
#   tools/android-emulator.sh launch           bring the app to the front
#   tools/android-emulator.sh type "<text>"    type into the focused field
#   tools/android-emulator.sh scroll down|up   swipe the screen
#   tools/android-emulator.sh adb <args>       run adb with the SDK's paths set
#   tools/android-emulator.sh selftest         open Settings, run the self-test, print the results
#   tools/android-emulator.sh logs             recent app JS logs and crashes
#
# Environment (set in .envrc.local, which this script loads):
#   ANDROID_HOME       required; the SDK folder (cmdline-tools/latest, emulator, platform-tools)
#   JAVA_HOME          JDK 17 for sdkmanager/avdmanager
#   ANDROID_AVD_HOME   where AVDs live (default: $ANDROID_SDK_ROOT/avd)
#   GG_AVD             AVD name (default: gg-pixel)
#   GG_AVD_IMAGE       system image (default: system-images;android-35;google_apis;x86_64)
#   GG_EMU_STATE       logs and pid files (default: $HOME/.cache/gg-emulator)
#   GG_WINDOW=1        show the emulator in a window on the host's desktop (DISPLAY, default :0)
#                      for hands-on testing over remote desktop; the default is headless
#   GG_GPU             emulator -gpu mode (default: host whenever the host has a desktop on
#                      DISPLAY, headless runs included; swiftshader_indirect without one)
#   GG_KEEP_STATE=1    save the emulator's state on exit (sign-ins, settings); the default
#                      always boots the saved default_boot snapshot, for repeatable test runs
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
# Machine settings (JAVA_HOME, ANDROID_HOME, Node on PATH) come from .envrc / .envrc.local.
if [ -f "$REPO/.envrc" ]; then pushd "$REPO" >/dev/null; . ./.envrc; popd >/dev/null; fi
ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
: "${ANDROID_SDK_ROOT:?set ANDROID_HOME in .envrc.local (see docs/ANDROID_EMULATOR.md)}"
export ANDROID_SDK_ROOT ANDROID_HOME="$ANDROID_SDK_ROOT"
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$ANDROID_SDK_ROOT/avd}"
export PATH="$ANDROID_SDK_ROOT/platform-tools:$ANDROID_SDK_ROOT/emulator:$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:$PATH"
AVD="${GG_AVD:-gg-pixel}"
IMAGE="${GG_AVD_IMAGE:-system-images;android-35;google_apis;x86_64}"
STATE="${GG_EMU_STATE:-$HOME/.cache/gg-emulator}"
APP_ID="org.glassgovernment.mobile"
PORT=8081
mkdir -p "$STATE"

running() { [ -f "$STATE/$1.pid" ] && kill -0 "$(cat "$STATE/$1.pid")" 2>/dev/null; }

stop() {
  if running "$1"; then kill -- "-$(cat "$STATE/$1.pid")" 2>/dev/null || kill "$(cat "$STATE/$1.pid")" 2>/dev/null || true; fi
  rm -f "$STATE/$1.pid"
}

booted() { [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; }

start_emulator() {
  if ! running emulator; then
    [ -r /dev/kvm ] && [ -w /dev/kvm ] || echo "warning: no read/write access to /dev/kvm; the emulator will be very slow or refuse to start" >&2
    local opts=(-avd "$AVD" -no-audio -no-boot-anim)
    # The host GPU is much faster than software rendering, headless too. On
    # mint (Intel Iris Plus 655) a headless run with -gpu host dumped the
    # accessibility tree 40% faster and drew a third as many janky frames.
    # It needs the desktop's X server; without one, fall back to software.
    # The socket alone is not enough: over SSH the desktop can refuse the
    # connection (a stale ~/.Xauthority cookie), and -gpu host then crashes at
    # boot. Use the host GPU only when the X server answers.
    local gpu=swiftshader_indirect
    if [ -S "/tmp/.X11-unix/X0" ]; then
      export DISPLAY="${DISPLAY:-:0}" XAUTHORITY="${XAUTHORITY:-$HOME/.Xauthority}"
      if command -v xset >/dev/null 2>&1 && xset q >/dev/null 2>&1; then
        gpu=host
      else
        echo "note: the desktop's X server refused the connection; using software rendering" >&2
      fi
    fi
    # A crashed emulator leaves its lock behind and the next boot refuses to start.
    local lock="$ANDROID_AVD_HOME/$AVD.avd/multiinstance.lock"
    [ -e "$lock" ] && ! pgrep -f "[q]emu-system.*$AVD" >/dev/null && rm -f "$lock"
    if [ "${GG_WINDOW:-0}" = 1 ]; then
      opts+=(-gpu "${GG_GPU:-$gpu}")
    else
      opts+=(-no-window -gpu "${GG_GPU:-$gpu}")
    fi
    [ "${GG_KEEP_STATE:-0}" = 1 ] || opts+=(-no-snapshot-save)
    setsid nohup emulator "${opts[@]}" >"$STATE/emulator.log" 2>&1 &
    echo $! >"$STATE/emulator.pid"
  fi
  adb wait-for-device
  local i=0
  until booted; do
    i=$((i + 1)); [ "$i" -gt 150 ] && { echo "emulator did not boot in 5 minutes; see $STATE/emulator.log" >&2; exit 1; }
    sleep 2
  done
}

start_metro() {
  if ! running metro; then
    # EXPO_NO_TYPESCRIPT_SETUP: otherwise `expo start` rewrites the tracked
    # tsconfig.json and .gitignore. CI=1: no interactive prompts (and no file
    # watching, so run restart-metro after new commits arrive).
    (cd "$REPO"
      EXPO_NO_TYPESCRIPT_SETUP=1 CI=1 setsid nohup npx expo start --port "$PORT" >"$STATE/metro.log" 2>&1 &
      echo $! >"$STATE/metro.pid")
  fi
  local i=0
  until curl -s "localhost:$PORT/status" | grep -q running; do
    i=$((i + 1)); [ "$i" -gt 90 ] && { echo "Metro did not start; see $STATE/metro.log" >&2; exit 1; }
    sleep 2
  done
  adb reverse "tcp:$PORT" "tcp:$PORT" >/dev/null
}

# With software rendering, "<app> isn't responding" dialogs are common:
# System UI after a cold boot, the launcher whenever the home screen shows.
dismiss_anr() {
  local i
  for i in 1 2 3; do
    local screen choice xy
    screen="$(nodes 2>/dev/null)" || return 0
    printf '%s\n' "$screen" | grep -q "isn't responding" || return 0
    # System UI must not be killed: wait for it. Anything else (usually the
    # home screen launcher) is closed.
    if printf '%s\n' "$screen" | grep -q "System UI isn't responding"; then choice="Wait"; else choice="Close app"; fi
    xy="$(printf '%s\n' "$screen" | awk -F'\t' -v w="$choice" '$2 == w || $3 == w { print $1; exit }')"
    # shellcheck disable=SC2086
    [ -n "$xy" ] && adb shell input tap $xy
    sleep 2
  done
}

launch() { dismiss_anr; adb shell monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; }

dump() {
  # uiautomator sometimes answers "null root node" while the screen redraws; retry.
  local i
  for i in 1 2 3 4 5; do
    if adb shell uiautomator dump /sdcard/gg-ui.xml 2>/dev/null | grep -q "dumped to"; then
      adb shell cat /sdcard/gg-ui.xml
      return 0
    fi
    sleep 1
  done
  echo "could not read the screen (uiautomator)" >&2
  return 1
}

# Print "x y<TAB>text<TAB>label" for every node with text or a label.
nodes() {
  dump | python3 -c '
import html, re, sys
for m in re.finditer(r"<node [^>]*>", sys.stdin.read()):
    n = m.group(0)
    # uiautomator writes an attribute in single quotes when its value holds a
    # double quote (a text such as: No records match "x"), so read both forms.
    # (No single quote may appear in this script: it sits in a shell string.)
    def attr(k):
        for q in (chr(34), chr(39)):
            a = re.search(" " + k + "=" + q + "([^" + q + "]*)" + q, n)
            if a:
                return html.unescape(a.group(1))
        return ""
    t, d = attr("text"), attr("content-desc")
    if not (t or d):
        continue
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", attr("bounds")))
    print(f"{(x1 + x2) // 2} {(y1 + y2) // 2}\t{t}\t{d}")
'
}

tap() {
  local xy
  dismiss_anr
  xy="$(nodes | awk -F'\t' -v w="$1" '$2 == w || $3 == w { print $1; exit }')"
  [ -n "$xy" ] || { echo "not on screen: $1" >&2; return 1; }
  # shellcheck disable=SC2086
  adb shell input tap $xy
}

# Vertical swipe through the middle of the screen as it is now (rotation
# included), so it lands on phones and tablets alike: down = see lower content.
swipe() {
  local wh w h x top bottom
  wh="$(adb shell dumpsys window displays 2>/dev/null | grep -o 'cur=[0-9]*x[0-9]*' | head -1 | cut -d= -f2)"
  w="${wh%x*}"; h="${wh#*x}"
  if [ -z "$wh" ] || [ -z "$w" ] || [ -z "$h" ]; then w=1080; h=2400; fi
  x=$((w / 2)); top=$((h * 30 / 100)); bottom=$((h * 75 / 100))
  if [ "${1:-down}" = up ]; then
    adb shell input swipe "$x" "$top" "$x" "$bottom" "${2:-300}"
  else
    adb shell input swipe "$x" "$bottom" "$x" "$top" "${2:-300}"
  fi
}

# tap, scrolling down first (up to 6 times) when the label is below the fold.
tap_scroll() {
  local i
  for i in 0 1 2 3 4 5 6; do
    nodes | awk -F'\t' -v w="$1" '$2 == w || $3 == w { f = 1 } END { exit !f }' && { tap "$1"; return; }
    swipe down
    sleep 1
  done
  echo "not on screen: $1" >&2
  return 1
}

case "${1:-status}" in
  setup)
    : "${JAVA_HOME:?set JAVA_HOME to a JDK 17}"
    sdkmanager "platform-tools" "emulator" "$IMAGE"
    mkdir -p "$ANDROID_AVD_HOME"
    echo no | avdmanager create avd -n "$AVD" -k "$IMAGE" -d pixel_7 --force
    sed -i 's/^hw.ramSize=.*/hw.ramSize=3072/; s/^disk.dataPartition.size=.*/disk.dataPartition.size=6G/' \
      "$ANDROID_AVD_HOME/$AVD.avd/config.ini"
    echo "AVD $AVD ready. Next: tools/android-emulator.sh up, then install a debug APK." ;;
  up)
    start_emulator
    start_metro
    adb shell pm path "$APP_ID" >/dev/null 2>&1 || { echo "app not installed: tools/android-emulator.sh install <debug apk>" >&2; exit 1; }
    launch
    echo "up: emulator $AVD, Metro on :$PORT, app launched (first bundle takes about 40 s)" ;;
  down)
    adb emu kill >/dev/null 2>&1 || true
    stop emulator; stop metro; echo down ;;
  status)
    adb devices
    running emulator && echo "emulator: running" || echo "emulator: stopped"
    running metro && echo "metro: $(curl -s "localhost:$PORT/status" || echo starting)" || echo "metro: stopped" ;;
  install)
    # The emulator boots from the default_boot snapshot and runs with
    # -no-snapshot-save, so an install is lost at the next boot unless the
    # snapshot is saved again here.
    apk="${2:?usage: install <apk>}"
    start_emulator
    adb install -r "$apk"
    adb emu avd snapshot save default_boot >/dev/null
    echo "installed and saved to the default_boot snapshot: $(adb shell dumpsys package "$APP_ID" | grep -m1 versionName | tr -d ' \r')" ;;
  restart-metro)
    stop metro; start_metro
    adb shell am force-stop "$APP_ID"; launch
    echo "Metro restarted; app relaunched on the current checkout" ;;
  shot)
    out="${2:-$STATE/shot.png}"; adb exec-out screencap -p >"$out"; echo "$out" ;;
  labels)
    dismiss_anr
    nodes | cut -f2,3 ;;
  nodes)
    dismiss_anr
    nodes ;;
  tap)
    tap "${2:?usage: tap \"<text or accessibility label>\"}" && echo "tapped: $2" ;;
  back)
    adb shell input keyevent 4 ;;
  launch)
    launch; echo "app launched" ;;
  type)
    # Types into the focused field. adb wants spaces as %s.
    adb shell input text "$(printf '%s' "${2:?usage: type \"<text>\"}" | sed 's/ /%s/g')" ;;
  scroll)
    case "${2:-down}" in
      down) swipe down ;;
      up) swipe up ;;
      *) echo "usage: scroll down|up" >&2; exit 2 ;;
    esac ;;
  adb)
    shift; adb "$@" ;;
  selftest)
    dismiss_anr
    tap "Settings" || true
    sleep 3
    tap_scroll "Run the self-test"   # Settings: opens the screen (below the fold at large text)
    sleep 3
    tap "Run the self-test"   # Self-test screen: runs it
    i=0
    until nodes | grep -q "passed, .* to check, .* failed"; do
      i=$((i + 1)); [ "$i" -gt 60 ] && { echo "self-test did not finish in 2 minutes" >&2; exit 1; }
      swipe down 200
      sleep 2
    done
    # Results are announced as "<check>: Pass|Check|Fail. <detail>"; scroll to collect all.
    { nodes; swipe up 200; sleep 1; nodes; } \
      | cut -f2,3 | tr '\t' '\n' | grep -E ': (Pass|Check|Fail)\. |passed, .* failed' | awk '!seen[$0]++' ;;
  logs)
    adb logcat -d | grep -E "ReactNativeJS|AndroidRuntime: FATAL|E AndroidRuntime" | tail -40 ;;
  *)
    awk 'NR > 1 && /^#/ { print; next } NR > 1 { exit }' "$0"; exit 2 ;;
esac
