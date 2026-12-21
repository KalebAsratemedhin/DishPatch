#!/usr/bin/env bash
# Works out which deployable services need a new image.
#
# A deployable is any directory with a Dockerfile under backend/services/<name>/,
# plus frontend/ and storefront/ (deployed under those names).
#
# Usage: changed-services.sh <before-sha> <head-sha> [requested]
#   requested: "" (auto-detect from the diff), "all", or a comma-separated list of names.
#
# Writes to $GITHUB_OUTPUT (or stdout when run locally):
#   matrix={"include":[{"name":..,"dir":..,"dockerfile":..,"secret":..}, ...]}
#   any=true|false
set -euo pipefail

BEFORE="${1:-}"
HEAD="${2:-HEAD}"
REQUESTED="$(echo "${3:-}" | tr -d '[:space:]')"
OUT="${GITHUB_OUTPUT:-/dev/stdout}"

# Discover deployables: parallel lists of names and directories.
NAMES=()
DIRS=()
for dockerfile in backend/services/*/Dockerfile frontend/Dockerfile storefront/Dockerfile; do
  [ -f "$dockerfile" ] || continue
  dir="$(dirname "$dockerfile")"
  NAMES+=("$(basename "$dir")")
  DIRS+=("$dir")
done

dir_of() {
  local i
  [ "${#NAMES[@]}" -gt 0 ] || return 1
  for i in "${!NAMES[@]}"; do
    if [ "${NAMES[$i]}" = "$1" ]; then echo "${DIRS[$i]}"; return 0; fi
  done
  return 1
}

SELECTED=()
select_all=false

if [ -n "$REQUESTED" ] && [ "$REQUESTED" != "all" ]; then
  IFS=',' read -ra SELECTED <<< "$REQUESTED"
elif [ "$REQUESTED" = "all" ] || [ -z "$BEFORE" ] || [[ "$BEFORE" =~ ^0+$ ]] \
    || ! git cat-file -e "${BEFORE}^{commit}" 2>/dev/null; then
  # Manual "all", first push, or force-push past a commit we no longer have.
  select_all=true
else
  changed="$(git diff --name-only "$BEFORE" "$HEAD")"
  # Shared code or workspace-wide config changes affect every image.
  if grep -qE '^(backend/packages/|package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|turbo\.json$|tsconfig[^/]*\.json$)' <<< "$changed"; then
    select_all=true
  elif [ "${#NAMES[@]}" -gt 0 ]; then
    for i in "${!NAMES[@]}"; do
      if grep -q "^${DIRS[$i]}/" <<< "$changed"; then SELECTED+=("${NAMES[$i]}"); fi
    done
    # The shared web UI only goes into the two web apps.
    if grep -q '^packages/ui/' <<< "$changed"; then
      for web in frontend storefront; do
        if dir_of "$web" > /dev/null && [[ ! " ${SELECTED[*]:-} " =~ " ${web} " ]]; then
          SELECTED+=("$web")
        fi
      done
    fi
  fi
fi

if [ "$select_all" = true ] && [ "${#NAMES[@]}" -gt 0 ]; then
  SELECTED=("${NAMES[@]}")
fi

json='[]'
if [ "${#SELECTED[@]}" -gt 0 ]; then
  for name in "${SELECTED[@]}"; do
    [ -n "$name" ] || continue
    if ! dir="$(dir_of "$name")"; then
      echo "::warning::'$name' has no Dockerfile; skipping"
      continue
    fi
    secret="RENDER_DEPLOY_HOOK_$(echo "$name" | tr 'a-z-' 'A-Z_')"
    json="$(jq -c --arg n "$name" --arg d "$dir" --arg s "$secret" \
      '. + [{name: $n, dir: $d, dockerfile: ($d + "/Dockerfile"), secret: $s}]' <<< "$json")"
  done
fi

any=false
[ "$json" != '[]' ] && any=true

echo "Services to build: $json" >&2
{
  echo "matrix={\"include\":$json}"
  echo "any=$any"
} >> "$OUT"
