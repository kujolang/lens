#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${BLOODSHOT:?Set BLOODSHOT to a configured Bloodshot checkout}"
cp caliper.blood "$BLOODSHOT/src/examples/flagship/"
(cd "$BLOODSHOT" && ./scripts/bloodshot verify caliper && ./scripts/bloodshot render caliper target/caliper.mp4 --no-audio)
cp "$BLOODSHOT/target/caliper.mp4" caliper.mp4
ffmpeg -v error -y -i "$BLOODSHOT/target/caliper.wav" -c:a flac caliper.flac
