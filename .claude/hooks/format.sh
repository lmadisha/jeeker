#!/bin/bash
# Formats the file Claude just edited. Never blocks.

INPUT=$(cat)
FILE_PATH=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty')

case "$FILE_PATH" in
  *.ts|*.tsx|*.js|*.jsx|*.json|*.md|*.css)
    cd "$CLAUDE_PROJECT_DIR" && npx --no-install prettier --write "$FILE_PATH" >/dev/null 2>&1
    ;;
esac

exit 0
