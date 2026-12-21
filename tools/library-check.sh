#!/usr/bin/env bash
# Library search, filter and sort checks on the Android emulator, through
# tools/android-emulator.sh (labels, tap, type). Reusable: run it after any
# change to the Library or the search engine. Read-only: it searches and taps
# filters, never saves, deletes or syncs on purpose.
#
#   tools/android-emulator.sh up          # first: emulator + Metro + app
#   tools/library-check.sh                # then: prints PASS/FAIL per check
#
# Exit status: 0 when every check passes, 1 otherwise. Screenshots of each
# step go to $GG_EMU_STATE/shots/library-*.png.
#
# The queries depend on the live catalog; override them when it changes:
#   GG_CHECK_QUERY      a search with more than 20 results  (default: madison police)
#   GG_CHECK_TYPO       a misspelling the vocabulary fixes  (default: survelliance)
#   GG_CHECK_FIXED      what the fix should be              (default: surveillance)
#   GG_CHECK_NONSENSE   a search with no results            (default: zzqxjv)
set -uo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
E="$REPO/tools/android-emulator.sh"
STATE="${GG_EMU_STATE:-$HOME/.cache/gg-emulator}"
mkdir -p "$STATE/shots"

QUERY="${GG_CHECK_QUERY:-madison police}"
TYPO="${GG_CHECK_TYPO:-survelliance}"
FIXED="${GG_CHECK_FIXED:-surveillance}"
NONSENSE="${GG_CHECK_NONSENSE:-zzqxjv}"
SEARCH_LABEL="Search the library by title, agency, summary or text"

fails=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1${2:+: $2}"; fails=$((fails + 1)); }
labels() { "$E" labels 2>/dev/null; }
# The same, with each element's center: "x y<TAB>text<TAB>label".
labels_xy() { "$E" nodes 2>/dev/null; }
shot() { "$E" shot "$STATE/shots/library-$1.png" >/dev/null 2>&1 || true; }

# Wait up to $2 seconds (default 20) for a label matching the regex $1.
wait_for() {
  local re="$1" until=$((SECONDS + ${2:-20}))
  while [ $SECONDS -lt $until ]; do
    labels | grep -Eq -- "$re" && return 0
    sleep 2
  done
  return 1
}

# Scroll down until a label matches $1 (at most $2 swipes, default 15).
scroll_to() {
  local i
  for i in $(seq 1 "${2:-15}"); do
    labels | grep -Eq -- "$1" && return 0
    "$E" scroll down >/dev/null 2>&1
  done
  labels | grep -Eq -- "$1"
}

scroll_top() {
  local i
  for i in $(seq 1 "${1:-15}"); do "$E" scroll up >/dev/null 2>&1; done
}

# Replace the search box's text with $1 and press the keyboard's search key.
search() {
  scroll_top 6
  "$E" tap "$SEARCH_LABEL" >/dev/null || return 1
  "$E" adb shell input keyevent KEYCODE_MOVE_END
  local i
  for i in $(seq 1 40); do "$E" adb shell input keyevent KEYCODE_DEL; done
  [ -n "$1" ] && "$E" type "$1" >/dev/null
  "$E" adb shell input keyevent KEYCODE_ENTER
}

# "12 of 489 records match" -> 12. The line heads the list: scroll up to it.
match_count() {
  scroll_top 4
  labels | grep -Eo '[0-9]+ of [0-9]+ records? match' | head -1 | cut -d' ' -f1
}

# A development build shows a warning toast over the bottom of the screen
# (React Native LogBox), on top of whatever is there. Close it: its close
# button has no label, so tap the right end of the toast.
dismiss_toast() {
  local xy w
  xy="$(labels_xy | awk -F'\t' '$3 ~ /Open debugger to view warnings/ { print $1; exit }')"
  [ -n "$xy" ] || return 0
  w="$("$E" adb shell wm size | grep -Eo '[0-9]+x[0-9]+' | tail -1 | cut -dx -f1)"
  "$E" adb shell input tap $((w - 84)) "${xy#* }"
}

echo "== Library checks on $("$E" adb shell getprop ro.product.model 2>/dev/null | tr -d '\r')"

# 1. The Library is up: the collections hub.
"$E" launch >/dev/null 2>&1
sleep 3
dismiss_toast
if wait_for 'COLLECTIONS \([0-9]+\)|Open collection ' 180; then pass "Library hub lists collections"; else fail "Library hub lists collections" "not shown in 180 s"; shot 1-hub; exit 1; fi
shot 1-hub

# 2. Focusing the empty box offers recent documents (and recent searches, if any).
"$E" tap "$SEARCH_LABEL" >/dev/null
if wait_for 'RECENT DOCUMENTS' 10; then pass "Empty search box suggests recent documents"; else fail "Empty search box suggests recent documents"; fi
shot 2-suggest-empty

# 3. Typing suggests top matches.
"$E" type "$QUERY" >/dev/null
if wait_for 'TOP MATCHES' 15; then pass "Typing suggests top matches"; else fail "Typing suggests top matches"; fi
shot 3-suggest-typed

# 4. Submitting lists ranked results with the count line and Best match.
"$E" adb shell input keyevent KEYCODE_ENTER
if wait_for '[0-9]+ of [0-9]+ records? match' 20; then
  total="$(match_count)"
  pass "Search lists results ($total match \"$QUERY\")"
else
  total=""
  fail "Search lists results" "no count line"
fi
labels | grep -q "Sort: Best match" && pass "Default sort reads Best match while searching" || fail "Default sort reads Best match while searching"
shot 4-results

# 5. More than 20 results: Show more pages in the rest, then goes away.
if [ -n "$total" ] && [ "$total" -gt 20 ]; then
  if scroll_to 'Show more results \([0-9]+ left\)' 20 && dismiss_toast; then
    left=$((total - 20))
    btn="Show $((left < 20 ? left : 20)) more results, $left left"
    if "$E" tap "$btn" >/dev/null; then
      sleep 2
      if [ "$total" -le 40 ]; then
        scroll_to 'Show more results' 25 && fail "Show more loads the rest" "button still there after the last page" || pass "Show more loads the rest"
      else
        pass "Show more loads another page"
      fi
    else
      fail "Show more loads the rest" "no button labeled \"$btn\""
    fi
  else
    fail "Show more appears with $total results"
  fi
  shot 5-show-more
else
  echo "SKIP  Show more (\"$QUERY\" has ${total:-no} results; set GG_CHECK_QUERY to one with more than 20)"
fi

# 6. Agency filter: the first agency chip's count becomes the result count.
scroll_top
chip="$(labels | awk -F'\t' '$2 ~ /^Agency filter: / && $2 !~ /All agencies/ { print $2; exit }')"
if [ -n "$chip" ]; then
  want="$(echo "$chip" | grep -Eo '\(([0-9]+)\)$' | tr -d '()')"
  "$E" tap "$chip" >/dev/null
  sleep 2
  got="$(match_count)"
  [ "$got" = "$want" ] && pass "Agency filter narrows results ($chip -> $got)" || fail "Agency filter narrows results" "$chip, count line says ${got:-nothing}"
  "$E" tap "Agency filter: All agencies (${total:-0})" >/dev/null 2>&1 || true
  shot 6-agency
else
  fail "Agency filter offers agencies for the results"
fi

# 7. Sort chips respond.
if "$E" tap "Sort: Date (oldest)" >/dev/null; then
  sleep 2
  [ "$(match_count)" = "$total" ] && pass "Sort by date keeps the same results" || fail "Sort by date keeps the same results"
  "$E" tap "Sort: Best match" >/dev/null 2>&1 || true
else
  fail "Sort chips are on screen"
fi

# 8. A misspelling: the website's fallback, and Did you mean as its own button.
search "$TYPO"
if wait_for 'Did you mean' 20; then pass "Misspelling offers Did you mean"; else fail "Misspelling offers Did you mean"; fi
shot 8-typo
if "$E" tap "Search for $FIXED" >/dev/null; then
  sleep 3
  labels | grep -q 'Did you mean' && fail "Did you mean runs the fixed search" "note still shown" || pass "Did you mean runs the fixed search"
else
  fail "Did you mean is a button" "no \"Search for $FIXED\""
fi

# 9. No results: the empty message says what to try.
search "$NONSENSE"
if wait_for 'No records match' 20; then pass "No results says what to try"; else fail "No results says what to try"; fi
shot 9-none

# Leave the box empty for the next run.
search ""

echo "== $fails failed; screenshots in $STATE/shots/library-*.png"
[ "$fails" -eq 0 ]
