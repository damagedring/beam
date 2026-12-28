#!/usr/bin/env bash
set -uo pipefail
export CI=1
unset BEAM_ORGANIZATION_DRIVE BEAM_TEST_ROOT
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1
evidence=$(mktemp -d "${BEAM_CHECK_EVIDENCE:-${TMPDIR:-/tmp}}/beam-inspection-check.XXXXXXXX") || exit 1
base_port=${BEAM_CHECK_PORT_START:-4173}
printf '%s\n' "$evidence"
export GITHUB_OUTPUT="$evidence/gate-outputs"
: > "$GITHUB_OUTPUT"
{ git rev-parse HEAD HEAD^{tree}; git status --porcelain=v1; node -v; npm -v; } > "$evidence/subject"
failed=0
stage() {
  local name=$1
  shift
  local command
  command=$(printf '%q ' "$@")
  printf '%s\n' "$command" >> "$evidence/commands"
  "$@" > "$evidence/$name.log" 2>&1
  local result=$?
  printf '%s %s\n' "$name" "$result" | tee -a "$evidence/status"
  if (( result != 0 )); then failed=1; fi
}
browser() {
  local name=$1 port=$2
  shift 2
  stage "$name" env BEAM_TEST_PORT="$port" PLAYWRIGHT_JSON_OUTPUT_FILE="$evidence/$name.json" \
    npx playwright test "$@" --output="$evidence/$name" --reporter=list,json
}
stage install-policy node tools/check-install-scripts.mjs
stage maintenance npm run check:maintenance
stage build npm run build
stage unit npm run test:unit
stage plan-full env PLAYWRIGHT_JSON_OUTPUT_FILE="$evidence/plan-0.json" npx playwright test flow.spec.mjs --list --reporter=json
for shard in 1 2; do
  stage "plan-$shard" env PLAYWRIGHT_JSON_OUTPUT_FILE="$evidence/plan-$shard.json" npx playwright test flow.spec.mjs --list --shard="$shard/2" --reporter=json
done
stage partition node tools/ci-gates.mjs plan "$evidence"
cp "$GITHUB_OUTPUT" "$evidence/plan-outputs"
: > "$GITHUB_OUTPUT"
browser flow-1 "$base_port" flow.spec.mjs --shard=1/2 &
first_shard=$!
browser flow-2 "$((base_port+5))" flow.spec.mjs --shard=2/2 &
second_shard=$!
wait "$first_shard"
wait "$second_shard"
for shard in 1 2; do
  stage "proof-$shard" node tools/ci-gates.mjs flow "$shard" "$evidence/flow-$shard.json"
done
value() { sed -n "s/^$1=//p" "$2"; }
stage combined-proof env CHECKS=success FLOWS=success \
  PLAN_1="$(value shard1 "$evidence/plan-outputs")" PLAN_2="$(value shard2 "$evidence/plan-outputs")" \
  ACTUAL_1="$(value shard1 "$GITHUB_OUTPUT")" ACTUAL_2="$(value shard2 "$GITHUB_OUTPUT")" node tools/ci-gates.mjs verify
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
stage default-rebuild npm run build
stage default-local node --test '--test-name-pattern=no runtime network submissions|packaged Beam release version' tests/release.test.mjs
stage rebuild-proof env EXPECTED_DIST="$(value distribution "$evidence/plan-outputs")" node tools/ci-gates.mjs rebuild
if awk '$2 != 0 { failure = 1 } END { exit !failure }' "$evidence/status"; then failed=1; fi
exit "$failed"
