#!/usr/bin/env bash
set -euo pipefail
base=${1:?Pass the release checkout}
node bench/layout.ts "$base"
node bench/marker-motion.ts "$base"
node bench/projected-markers.ts "$base/web"
