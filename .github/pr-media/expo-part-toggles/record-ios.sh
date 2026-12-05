#!/usr/bin/env bash
# Records the Fast & Curious detail screen after fill-ios.sh: the top of the screen, the shot list scrolled in,
# then back up.   UDID=<simulator> OUT=<capture.mov> bash record-ios.sh
set -euo pipefail
UDID=${UDID:?set UDID}
OUT=${OUT:?set OUT}
APP=com.heristop.leclap
TMP=$(mktemp -d)

cat >"$TMP/scroll.yaml" <<Y
appId: $APP
---
- extendedWaitUntil:
    visible: "never shown, a plain wait"
    timeout: 4000
    optional: true
- swipe:
    start: 50%, 50%
    end: 50%, 15%
- extendedWaitUntil:
    visible: "never shown, a plain wait"
    timeout: 4000
    optional: true
- swipe:
    start: 50%, 25%
    end: 50%, 60%
- extendedWaitUntil:
    visible: "never shown, a plain wait"
    timeout: 3000
    optional: true
Y

xcrun simctl io "$UDID" recordVideo --codec h264 --force "$OUT" &
REC=$!
sleep 3
maestro --device "$UDID" test "$TMP/scroll.yaml" >/dev/null 2>&1
kill -INT "$REC"
wait "$REC" || true
