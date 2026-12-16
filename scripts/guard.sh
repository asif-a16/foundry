#!/usr/bin/env bash
# Guard-file list from guard.toml at a given revision. Sourced by merge.sh, or:
#   bash scripts/guard.sh files <rev>             # print the guard list
#   bash scripts/guard.sh overlay <base> <rev>    # check out <rev> with <base>'s guard files

# Quoted entries of the [$2] sections of guard.toml and project/guard.toml at revision $1.
entries() {
  { git show "$1:guard.toml"; git show "$1:project/guard.toml" 2>/dev/null || true; } | awk -v s="[$2]" '/^\[/{on=($0==s); next} on && !/^[[:space:]]*#/' \
    | grep -o '"[^"]*"' | tr -d '"'
}
guard_files() { entries "$1" guard; }

# Files changed from $2 to $3 that match a [ui] glob at revision $1.
ui_touched() {
  local f p pats; mapfile -t pats < <(entries "$1" ui)
  git diff --no-renames --name-only "$2" "$3" | while read -r f; do
    for p in "${pats[@]}"; do [[ "$f" == $p ]] && { echo "$f"; break; }; done
  done
}

# Lines of TOML section $1 and its subtables (`on`), or all other lines (`off`), from stdin.
section() {
  awk -v s="$1" -v want="$2" '/^\[/{h=$0; gsub(/^\[+|\].*$/, "", h); on=(h==s || index(h, s".")==1)} (on && want=="on") || (!on && want=="off")'
}

# Entries of the guard list at $1 that the change from $2 to $3 touches.
guard_touched() {
  local changed; changed="$(git diff --no-renames --name-only "$2" "$3")"
  local g f s
  while read -r g; do
    case "$g" in
      *#*) f="${g%%#*}"; s="${g#*#}"
           [ "$(git show "$2:$f" 2>/dev/null | section "$s" on)" = "$(git show "$3:$f" 2>/dev/null | section "$s" on)" ] || echo "$g" ;;
      */)  [[ $'\n'"$changed" == *$'\n'"$g"* ]] && echo "$g" ;;
      *)   [[ $'\n'"$changed"$'\n' == *$'\n'"$g"$'\n'* ]] && echo "$g" ;;
    esac
  done < <(guard_files "$1")
}

# Work tree = revision $2, except every guard file, directory or section comes from $1.
# guard.toml is base's, so a section only the PR has is dropped.
guard_overlay() {
  git checkout -q --detach "$2" || return 1
  local g f s
  while read -r g; do
    case "$g" in
      *#*) f="${g%%#*}"; s="${g#*#}"
           { section "$s" off < "$f"; git show "$1:$f" | section "$s" on; } > "$f.guard" && mv "$f.guard" "$f" ;;
      *)   rm -rf "$g"; git checkout -q "$1" -- "$g" 2>/dev/null || true ;;
    esac
  done < <(guard_files "$1")
  git show "$1:guard.toml" > guard.toml
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  set -euo pipefail
  case "${1:-}" in
    files)   guard_files "${2:?rev}" ;;
    overlay) guard_overlay "${2:?base}" "${3:?rev}" ;;
    *) echo "usage: guard.sh files <rev> | overlay <base> <rev>" >&2; exit 2 ;;
  esac
fi
