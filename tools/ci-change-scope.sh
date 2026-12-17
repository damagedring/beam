#!/usr/bin/env bash
# A failed or incomplete comparison must never make a change eligible to skip.
set -euo pipefail

base=${1:-}
head=${2:-}
mode=${3:-}
if [[ $mode != push && $mode != pull_request ]] ||
   [[ ! $base =~ ^[0-9a-f]{40}$ || ! $head =~ ^[0-9a-f]{40}$ ]]; then
  echo full
  exit
fi

paths=$(mktemp)
trap 'rm -f "$paths"' EXIT
# Compare the checked-out PR merge tree to its exact base. Do not follow renames:
# moving app files into docs must still be classified as an app change.
if [[ $(git rev-parse HEAD) != "$head" ]] ||
   ! git diff --no-renames --name-only -z "$base" "$head" -- > "$paths"; then
  echo full
  exit
fi

if [[ ! -s $paths ]]; then
  echo full
  exit
fi

while IFS= read -r -d '' path; do
  case "$path" in
    README.md|AGENTS.md|docs/*.md) ;;
    *) echo full; exit ;;
  esac
done < "$paths"
# LICENSE is not on this list: the build ships it as LICENSE.txt.
echo docs
