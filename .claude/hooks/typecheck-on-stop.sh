#!/bin/bash
# When a turn ends with TypeScript changes, check types and send failures back.

INPUT=$(cat)

# Avoid looping: if this hook already sent Claude back to work, let it stop.
if [ "$(echo "$INPUT" | jq -r '.stop_hook_active')" = "true" ]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR" || exit 0

if ! git status --porcelain 2>/dev/null | grep -Eq '\.(ts|tsx)$'; then
  exit 0
fi

OUTPUT=$(pnpm -s typecheck 2>&1)
if [ $? -ne 0 ]; then
  echo "Type errors remain. Fix these before finishing:" >&2
  echo "$OUTPUT" | tail -n 30 >&2
  exit 2
fi

exit 0
