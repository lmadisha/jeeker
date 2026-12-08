#!/bin/sh
# Proves the hooks block protected branches and allow normal ones.
set -u
hooks="$(cd "$(dirname "$0")/../.githooks" && pwd)"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
cd "$tmp" && git init -q && git config user.email t@t && git config user.name t && git config core.hooksPath "$hooks"
fail=0
for b in main master staging develop feat/1-x; do
  git checkout -q -B "$b"
  if git commit -q --allow-empty -m t 2>/dev/null; then got=allowed; else got=blocked; fi
  want=blocked; [ "$b" = feat/1-x ] && want=allowed
  [ "$got" = "$want" ] || { echo "FAIL commit on $b: $got"; fail=1; }
  echo "refs/heads/x 0 refs/heads/$b 0" | "$hooks/pre-push" 2>/dev/null && got=allowed || got=blocked
  [ "$got" = "$want" ] || { echo "FAIL push to $b: $got"; fail=1; }
done
[ $fail = 0 ] && echo "git hooks OK"
exit $fail
