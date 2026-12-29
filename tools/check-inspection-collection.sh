#!/usr/bin/env bash
set -uo pipefail
export CI=1
unset BEAM_ORGANIZATION_DRIVE BEAM_TEST_ROOT
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1
evidence=$(mktemp -d "${BEAM_CHECK_EVIDENCE:-${TMPDIR:-/tmp}}/beam-inspection-check.XXXXXXXX") || exit 1
base_port=${BEAM_CHECK_PORT_START:-4173}
shards=${BEAM_CHECK_FLOW_SHARDS:-2}
browser_attempts=${BEAM_CHECK_BROWSER_ATTEMPTS:-1}
[[ $shards =~ ^([2-9]|1[0-6])$ && $browser_attempts =~ ^[1-3]$ ]] || exit 2
printf '%s\n' "$evidence"
export GITHUB_OUTPUT="$evidence/gate-outputs"
: > "$GITHUB_OUTPUT"
{ git rev-parse HEAD HEAD^{tree}; git status --porcelain=v1; node -v; npm -v; } > "$evidence/subject"
capture() {
  local name=$1
  shift
  local command
  command=$(printf '%q ' "$@")
  printf '%s %s\n' "$name" "$command" >> "$evidence/commands"
  "$@" > "$evidence/$name.log" 2>&1
  local result=$?
  printf '%s %s\n' "$name" "$result" >> "$evidence/attempt-status"
  return "$result"
}
record() {
  printf '%s %s\n' "$1" "$2" | tee -a "$evidence/status"
}
stage() {
  capture "$@"
  record "$1" "$?"
}
browser() {
  local name=$1 port=$2
  shift 2
  local attempt run result limit=1
  case "$name" in
    flow-*|returns) limit=$browser_attempts ;;
  esac
  for ((attempt=1; attempt<=limit; attempt++)); do
    run="$name.attempt-$attempt"
    capture "$run" env BEAM_TEST_PORT="$port" PLAYWRIGHT_JSON_OUTPUT_FILE="$evidence/$run.json" \
      npx playwright test "$@" --output="$evidence/$run" --reporter=list,json
    result=$?
    if (( result != 1 || attempt == limit )); then break; fi
    if ! capture "$run-timeout-check" node tools/ci-gates.mjs local-timeouts "$evidence/$run.json"; then break; fi
  done
  ln -s "$run.json" "$evidence/$name.json"
  record "$name" "$result"
}
flow_lane() {
  local shard
  for ((shard=$1; shard<=shards; shard+=2)); do
    browser "flow-$shard" "$2" flow.spec.mjs --shard="$shard/$shards"
  done
}
stage install-policy node tools/check-install-scripts.mjs
stage maintenance npm run check:maintenance
stage build npm run build
stage unit npm run test:unit
stage plan-full env PLAYWRIGHT_JSON_OUTPUT_FILE="$evidence/plan-0.json" npx playwright test flow.spec.mjs --list --reporter=json
for ((shard=1; shard<=shards; shard++)); do
  stage "plan-$shard" env PLAYWRIGHT_JSON_OUTPUT_FILE="$evidence/plan-$shard.json" npx playwright test flow.spec.mjs --list --shard="$shard/$shards" --reporter=json
done
if (( shards == 2 )); then
  stage partition node tools/ci-gates.mjs plan "$evidence"
else
  stage partition node tools/ci-gates.mjs local-plan "$evidence" "$shards"
fi
cp "$GITHUB_OUTPUT" "$evidence/plan-outputs"
: > "$GITHUB_OUTPUT"
if [[ ${BEAM_CHECK_SERIAL_LANES:-0} == 1 ]]; then
  flow_lane 1 "$base_port"
  flow_lane 2 "$((base_port+5))"
else
  flow_lane 1 "$base_port" &
  first_shard=$!
  flow_lane 2 "$((base_port+5))" &
  second_shard=$!
  wait "$first_shard"
  wait "$second_shard"
fi
value() { sed -n "s/^$1=//p" "$2"; }
if (( shards == 2 )); then
  for shard in 1 2; do
    stage "proof-$shard" node tools/ci-gates.mjs flow "$shard" "$evidence/flow-$shard.json"
  done
  stage combined-proof env CHECKS=success FLOWS=success \
    PLAN_1="$(value shard1 "$evidence/plan-outputs")" PLAN_2="$(value shard2 "$evidence/plan-outputs")" \
    ACTUAL_1="$(value shard1 "$GITHUB_OUTPUT")" ACTUAL_2="$(value shard2 "$GITHUB_OUTPUT")" node tools/ci-gates.mjs verify
else
  stage combined-proof env EXPECTED_PLAN="$(value proof "$evidence/plan-outputs")" node tools/ci-gates.mjs local-flow "$evidence" "$shards"
fi
browser visual "$((base_port+1))" appearance.visual.spec.mjs
stage visual-proof node tools/ci-gates.mjs visual "$evidence/visual.json"
browser returns "$((base_port+2))" --config playwright.perf.config.mjs returns-longevity
stage returns-proof node tools/ci-gates.mjs returns "$evidence/returns.json"
browser outbound "$((base_port+3))" --config playwright.perf.config.mjs outbound-evidence
stage outbound-proof node tools/ci-gates.mjs outbound "$evidence/outbound.json"
stage configured-build env BEAM_ORGANIZATION_DRIVE=1 npm run build
BEAM_ORGANIZATION_DRIVE=1 browser configured "$((base_port+4))" organization-drive.flow.spec.mjs
stage configured-proof node tools/ci-gates.mjs configured "$evidence/configured.json" "$evidence/plan-0.json"
BEAM_ORGANIZATION_DRIVE=1 browser s4-shift "$((base_port+4))" archive-collection.spec.mjs
stage s4-shift-proof node tools/ci-gates.mjs s4-shift "$evidence/s4-shift.json"
stage default-rebuild npm run build
stage default-local node --test '--test-name-pattern=no runtime network submissions|packaged Beam release version' tests/release.test.mjs
stage rebuild-proof env EXPECTED_DIST="$(value distribution "$evidence/plan-outputs")" node tools/ci-gates.mjs rebuild
awk '$2 != 0 { failure = 1 } END { exit failure }' "$evidence/status"
