#!/usr/bin/env bash
# Fills Fast & Curious on an iPhone simulator running a Release build of LeClap: first name, then answers 1
# and 2 uploaded from the photo library (the simulator has no camera), leaving answer 3 unfilmed.
#
#   UDID=<simulator> bash fill-ios.sh                # branch: Parts card above the list, so it scrolls
#   RESUME=1 UDID=<simulator> bash fill-ios.sh       # continue on the screen as it is: only answer 2
#   UDID=<simulator> SIDE=before bash fill-ios.sh    # base: no Parts card, the whole list fits
#
# Maestro's iOS driver is flaky around the scroll and the landscape record screen, so each step is retried
# until a screenshot or the view hierarchy confirms it. While the record screen is landscape, taps are given
# in portrait coordinates, (402 - y, x), and `visible` assertions cannot see its elements.
set -euo pipefail

UDID=${UDID:?set UDID to the booted simulator}
APP=com.heristop.leclap
if [ "${SIDE:-after}" = before ]; then
  NAME_POINT='40%,36%'; SCROLL=0; AFTER_NAME=02/05; AFTER_ALL=04/05
else
  NAME_POINT='40%,65%'; SCROLL=1; AFTER_NAME=03/05; AFTER_ALL=05/05
fi
TMP=$(mktemp -d)

flow() { # flow <name> <yaml commands...>: run a one-off Maestro flow
  local f="$TMP/$1.yaml"
  shift
  printf 'appId: %s\n---\n%s\n' "$APP" "$*" >"$f"
  maestro --device "$UDID" test "$f" >/dev/null 2>&1
}
sleepy() { sleep "$1"; }
width() { # screenshot width: 2622 while the record screen is landscape, 1206 in portrait
  xcrun simctl io "$UDID" screenshot "$TMP/s.png" >/dev/null 2>&1
  sips -g pixelWidth "$TMP/s.png" | awk '/pixelWidth/ {print $2}'
}
has() { # has <text>: the text is in the view hierarchy
  maestro --device "$UDID" hierarchy 2>/dev/null | grep -q "\"accessibilityText\" : \"$1\""
}

if [ -z "${RESUME:-}" ]; then
xcrun simctl terminate "$UDID" "$APP" >/dev/null 2>&1 || true
xcrun simctl launch "$UDID" "$APP" >/dev/null
sleepy 8
xcrun simctl openurl "$UDID" leclap://template/fast-curious
sleepy 5

for try in 1 2 3 4; do
  flow name "- tapOn:
    point: $NAME_POINT
- extendedWaitUntil:
    visible: \"Enter First name\"
    timeout: 6000
- tapOn: \"Enter First name\"
- inputText: \"Maya\"
- tapOn: \"Done\"" && break
  sleepy 2
done
sleepy 3
has "$AFTER_NAME" || { echo "name step failed" >&2; exit 1; }
fi

shot() { # shot <row> <tile x> <tile y>
  for try in 1 2 3 4 5; do
    if [ "$SCROLL" = 1 ]; then
      flow scroll '- swipe:
    start: 50%, 50%
    end: 50%, 15%'
      sleepy 3
    fi
    flow open "- tapOn: \"$1\""
    sleepy 8
    [ "$(width)" = 2622 ] && break
    [ "$try" = 5 ] && { echo "$1 did not open" >&2; exit 1; }
  done
  flow choose '- tapOn:
    point: 129,437'
  sleepy 8
  flow pick "- tapOn:
    point: $2,$3"
  sleepy 8
  flow confirm '- tapOn:
    point: 358,763'
  sleepy 10
  [ "$(width)" = 1206 ] || { echo "$1 did not return" >&2; exit 1; }
}

[ -n "${RESUME:-}" ] || shot "Answer #1" 243 136
shot "Answer #2" 243 287
has "$AFTER_ALL" || echo "warning: progress is not $AFTER_ALL" >&2
echo done
