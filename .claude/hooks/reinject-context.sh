#!/bin/bash
# Runs after a compaction. Its output is added back to Claude's context.

cd "$CLAUDE_PROJECT_DIR" || exit 0

echo "Reminders after compaction:"
echo "- Money is integer cents. The API decides all money and hiring."
echo "- Every endpoint calls can(user, permission, record). Every table has a tested access policy."
echo "- One task per branch. Never commit to main. One migration per pull request."
echo "- Read only the doc you need from docs/. Check docs/decisions.md before inventing a rule."
echo "Current branch: $(git rev-parse --abbrev-ref HEAD 2>/dev/null)"
echo "Recent commits:"
git log --oneline -5 2>/dev/null
