#!/usr/bin/env bash
set -euo pipefail
base=${1:?Pass the release checkout}
node bench/layout.mjs "$base"
node bench/marker-motion.mjs "$base"
node bench/projected-markers.mjs "$base/web"
