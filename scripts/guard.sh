#!/usr/bin/env bash
# Guard-file list from guard.toml at a given revision. Sourced by merge.sh, or:
#   bash scripts/guard.sh files <rev>             # print the guard list
#   bash scripts/guard.sh overlay <base> <rev>    # check out <rev> with <base>'s guard files

# Quoted entries of the [guard] sections of guard.toml and project/guard.toml at revision $1.
guard_files() {
  { git show "$1:guard.toml"; git show "$1:project/guard.toml" 2>/dev/null || true; } | awk '/^\[/{on=($0=="[guard]"); next} on && !/^[[:space:]]*#/' \
    | grep -o '"[^"]*"' | tr -d '"'
}

# Entries of the guard list at $1 that the change from $2 to $3 touches.
guard_touched() {
  local changed; changed="$(git diff --no-renames --name-only "$2" "$3")"
  local g
  while read -r g; do
    case "$g" in
      */)  [[ $'\n'"$changed" == *$'\n'"$g"* ]] && echo "$g" ;;
      *)   [[ $'\n'"$changed"$'\n' == *$'\n'"$g"$'\n'* ]] && echo "$g" ;;
    esac
  done < <(guard_files "$1")
}

# Work tree = revision $2, except every guard file or directory comes from $1.
guard_overlay() {
  git checkout -q --detach "$2" || return 1
  local g
  while read -r g; do
    rm -rf "$g"; git checkout -q "$1" -- "$g" 2>/dev/null || true
  done < <(guard_files "$1")
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  set -euo pipefail
  case "${1:-}" in
    files)   guard_files "${2:?rev}" ;;
    overlay) guard_overlay "${2:?base}" "${3:?rev}" ;;
    *) echo "usage: guard.sh files <rev> | overlay <base> <rev>" >&2; exit 2 ;;
  esac
fi
