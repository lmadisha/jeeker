#!/bin/sh
# Proves the branch and migration protections in a disposable repository.
set -eu
repo="$(cd "$(dirname "$0")/.." && pwd)"
hooks="$repo/.githooks"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
git config user.email t@t
git config user.name t
git config commit.gpgsign false
git config core.hooksPath "$hooks"
fail=0
for b in main master staging develop feat/1-x; do
  git checkout -q -B "$b"
  if git commit -q --allow-empty -m t 2>/dev/null; then got=allowed; else got=blocked; fi
  want=blocked; [ "$b" = feat/1-x ] && want=allowed
  [ "$got" = "$want" ] || { echo "FAIL commit on $b: $got"; fail=1; }
  echo "refs/heads/x 0 refs/heads/$b 0" | "$hooks/pre-push" 2>/dev/null && got=allowed || got=blocked
  [ "$got" = "$want" ] || { echo "FAIL push to $b: $got"; fail=1; }
done

check() {
  want=$1 label=$2 message=$3
  shift 3
  got=0
  output=$("$@" 2>&1 >/dev/null) || got=$?
  if [ "$got" != "$want" ]; then
    printf 'FAIL %s: expected exit %s, got %s\n' "$label" "$want" "$got"
    [ -z "$output" ] || printf '  %s\n' "$output"
    fail=1
  elif [ -n "$message" ]; then
    case "$output" in
      *"$message"*) ;;
      *) printf 'FAIL %s: expected stderr to contain "%s", got "%s"\n' "$label" "$message" "$output"; fail=1 ;;
    esac
  fi
}

merged=database/migrations/001_merged.sql
new=database/migrations/002_new.sql
renamed=database/migrations/001_renamed.sql
mkdir -p database/migrations
echo 'select 1;' > "$merged"
git add "$merged"
git commit -qm 'Seed develop migration'
base=$(git rev-parse HEAD)
git update-ref refs/remotes/origin/develop "$base"

for change in changed staged removed renamed; do
  case "$change" in
    changed) echo 'select 2;' >> "$merged"; git add "$merged" ;;
    staged) echo 'select 2;' >> "$merged"; git add "$merged"; echo 'select 1;' > "$merged" ;;
    removed) git rm -q "$merged" ;;
    renamed) git mv "$merged" "$renamed" ;;
  esac
  check 1 "commit with $change merged migration" "$merged" git commit -qm "$change"
  git restore --source="$base" --staged --worktree -- database/migrations
  git reset -q "$base"
done

echo 'select 2;' > "$new"
git add "$new"
check 0 'commit adding a migration' '' git commit -qm 'Add branch migration'
check 0 'CI base with added migration' '' sh "$repo/scripts/check-migrations.sh" HEAD^1
echo 'select 3;' >> "$new"
git add "$new"
check 0 'commit updating a branch migration' '' git commit -qm 'Update branch migration'

git checkout -qb upstream "$base"
echo 'select 4;' > database/migrations/003_upstream.sql
git add database/migrations/003_upstream.sql
git commit -qm 'Add upstream migration'
git update-ref refs/remotes/origin/develop HEAD
git checkout -q feat/1-x
echo ordinary > ordinary.txt
git add ordinary.txt
check 0 'commit with an ordinary file while develop is ahead' '' git commit -qm 'Add ordinary file'
git merge -q --no-commit origin/develop 2>/dev/null
check 0 'commit merging a new develop migration' '' git commit -qm 'Merge develop'

check_edit() {
  check "$1" "Claude edit of $2${4-}" "${3-}" "$repo/.claude/hooks/protect-files.sh" <<EOF
{"tool_input":{"file_path":"$PWD/$2"}}
EOF
}

check_edit 2 "$merged" 'merged migration'
rm "$merged"
check_edit 2 "$merged" 'merged migration' ' after local deletion'
git restore -- "$merged"
for path in .env pnpm-lock.yaml .git/config database/schema/schema.sql; do
  check_edit 2 "$path"
done
for path in "$new" .env.example ordinary.txt; do
  check_edit 0 "$path"
done

echo 'select 5;' >> "$merged"
git add "$merged"
git -c core.hooksPath=/dev/null commit -qm 'Change merged migration for CI fixture'
cd database
check 1 'CI base with changed migration, from a subfolder' "$merged" sh "$repo/scripts/check-migrations.sh" HEAD^1
cd ..
check 1 'CI base that does not exist' '' sh "$repo/scripts/check-migrations.sh" missing-base

[ "$fail" != 0 ] || echo "git hooks OK"
exit $fail
