#!/bin/zsh
# Records the builder walk (builder-walk.yaml) on a booted iOS simulator running a Release build of the app.
# Usage: record-ios.sh <udid> <before|after>; writes build/pr-320/cap/phone-<side>.mp4 from the repository root.
set -eu
udid=$1
side=$2
here=${0:A:h}
out=build/pr-320/cap/phone-$side.mp4
mkdir -p ${out:h}
xcrun simctl io $udid recordVideo --codec h264 --force $out &
recorder=$!
sleep 6
maestro --device $udid test -e OUT=$side $here/builder-walk.yaml
sleep 8
kill -INT $recorder
wait $recorder
