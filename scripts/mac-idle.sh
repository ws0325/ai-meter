#!/bin/bash
# Synthetic steady-state comparison. Use the regular sampler for installed app results.
set -euo pipefail
cd "$(dirname "$0")/.."
seconds="${1:-360}"
stage="$(mktemp -d)"
pid=""
cleanup() {
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -rf "$stage"
}
trap cleanup EXIT
app="$stage/QuotaWink.app"
bin="$app/Contents/MacOS"
mkdir -p "$bin" "$app/Contents/Resources" "$stage/home"
cp mac/Info.plist "$app/Contents/"
plutil -replace CFBundleIdentifier -string local.argus.idleprobe "$app/Contents/Info.plist"
cp i18n/catalog.json shared/accents.json shared/officialNames.json "$app/Contents/Resources/"
node scripts/runtimes.mjs "darwin-$(node -p 'process.arch')" "$stage/dist"
cp "$stage/dist/bin/node" "$bin/"
cp "${ARGUS_IDLE_SERVICE:-dist/server.mjs}" "$stage/server.mjs"
swiftc -parse-as-library -swift-version 5 -O -framework AppKit \
  mac/Status.swift mac/DashboardTheme.swift mac/OneReset.swift mac/Localization.swift mac/Island*.swift mac/Tests/Idle.swift -o "$bin/QuotaWink"
codesign -fs - "$app" 1>&2
clang -O2 -Wall -Wextra -D ARGUS_IDLE_TEST scripts/mac-performance.c -o "$stage/sampler"
node --input-type=module - "$stage/home" <<'NODE'
import {mkdirSync, writeFileSync, utimesSync} from 'node:fs'
import {join} from 'node:path'
const root = process.argv[2], at = new Date(Date.now()-86400000), timestamp = at.toISOString()
writeFileSync(join(root,'fixture'),'synthetic')
for (let i=0; i<1000; i++) {
  const claude=i<500
  const dir=join(root,claude ? '.claude/projects' : '.codex/sessions',String(Math.floor(i/20)))
  mkdirSync(dir,{recursive:true})
  const file=join(dir,i+'.jsonl')
  const row=claude ? {type:'assistant',timestamp,sessionId:'s'+i,requestId:'r'+i,message:{id:'m'+i,model:'claude-sonnet-4-5',usage:{input_tokens:100, output_tokens:20}}}
    : {type:'event_msg',timestamp,payload:{type:'token_count',info:{total_token_usage:{total_tokens:120},last_token_usage:{input_tokens:100,output_tokens:20,total_tokens:120}}}}
  writeFileSync(file, JSON.stringify(row)+'\n')
  utimesSync(file,at,at)
}
NODE
"$bin/QuotaWink" "$stage" > "$stage/startup" &
pid=$!
for i in {1..25}; do
  if grep -q '^ready$' "$stage/startup"; then break; fi
  kill -0 "$pid"
  sleep 1
done
grep -q '^ready$' "$stage/startup"
[[ "$(sqlite3 "$stage/data/usage.sqlite" 'SELECT count(*) FROM events')" == 1000 ]] || { echo 'Fixture failed' >&2; exit 1; }
# Keep initial history scanning and worker teardown out of the sample.
sleep 62
"$stage/sampler" "$pid" "$seconds"
