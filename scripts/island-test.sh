#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
swiftc -j "$(sysctl -n hw.logicalcpu)" -warnings-as-errors -parse-as-library -swift-version 5 -D ISLAND_TESTS -framework AppKit \
  mac/Status.swift mac/DashboardTheme.swift mac/OneReset.swift mac/Localization.swift mac/Island*.swift mac/Tests/IslandTests.swift -o "$stage/IslandTests"
if [[ -n "${AI_METER_ISLAND_RENDERS:-}" ]]; then mkdir -p "$AI_METER_ISLAND_RENDERS"; fi
"$stage/IslandTests"
