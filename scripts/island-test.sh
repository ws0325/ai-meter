#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
compile_island_test() {
  swiftc -j "$(sysctl -n hw.logicalcpu)" -warnings-as-errors -parse-as-library -swift-version 5 -D ISLAND_TESTS -framework AppKit \
    mac/Status.swift mac/DashboardTheme.swift mac/OneReset.swift mac/Localization.swift mac/Island*.swift "mac/Tests/$1.swift" -o "$stage/$1"
}
compile_island_test IslandTests
if [[ -n "${AI_METER_ISLAND_RENDERS:-}" ]]; then mkdir -p "$AI_METER_ISLAND_RENDERS"; fi
"$stage/IslandTests"
if [[ "${ARGUS_TEST_IDLE:-}" == 1 ]]; then
  # Separate process so unrelated test windows cannot drive callbacks during the minute at rest.
  compile_island_test Idle
  "$stage/Idle"
fi
