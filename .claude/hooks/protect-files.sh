#!/bin/bash
# Blocks edits to secrets, the lockfile, git internals, the generated schema
# file and merged migrations. Exit 2 blocks the edit and tells Claude why.

INPUT=$(cat)
FILE_PATH=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty')
FILE_PATH="${FILE_PATH//\\//}"

# .env.example is meant to be edited.
if [[ "$FILE_PATH" == *".env.example" ]]; then
  exit 0
fi

PROTECTED_PATTERNS=(".env" "pnpm-lock.yaml" "package-lock.json" ".git/")

for pattern in "${PROTECTED_PATTERNS[@]}"; do
  if [[ "$FILE_PATH" == *"$pattern"* ]]; then
    echo "Blocked: $FILE_PATH matches protected pattern '$pattern'." >&2
    exit 2
  fi
done

# schema.sql is rewritten by `dbmate up`. Never edit it by hand.
if [[ "$FILE_PATH" == *"database/schema/schema.sql" ]]; then
  echo "Blocked: schema.sql is generated. Add a migration and run 'dbmate up'." >&2
  exit 2
fi

# Migrations are forward-only: a merged migration must not change.
if [[ "$FILE_PATH" == *"database/migrations/"* ]]; then
  if git -C "${FILE_PATH%/*}" cat-file -e "origin/develop:./${FILE_PATH##*/}" 2>/dev/null; then
    echo "Blocked: $FILE_PATH is a merged migration. Create a new migration instead." >&2
    exit 2
  fi
fi

exit 0
