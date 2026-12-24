#!/bin/sh
# Fails when a merged migration was changed, removed or renamed: databases have already run it.
# The pre-commit hook checks what is staged. CI passes the commit to compare with.
set -eu

if [ "$#" -eq 0 ]; then
  base=$(git merge-base HEAD origin/develop 2>/dev/null) || exit 0
else
  base=$1
fi

changed=$(git diff --cached --name-only --no-renames --diff-filter=a "$base" -- :/database/migrations) || exit 1
if [ -n "$changed" ]; then
  printf 'Merged migrations cannot change. Restore each file and write a new migration:\n%s\n' "$changed" >&2
  exit 1
fi
