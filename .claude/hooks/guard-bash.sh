#!/bin/bash
# Blocks shell commands that break the git rules or can destroy data.

INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')

block() {
  echo "Blocked: $1" >&2
  exit 2
}

if echo "$COMMAND" | grep -Eq 'git +push.*(--force|--force-with-lease| -f( |$))'; then
  block "force pushes are not allowed. Rebase locally and push normally."
fi

if echo "$COMMAND" | grep -Eq 'git +push +[^ ]+ +(main|master)( |$)'; then
  block "never push to main. Open a pull request from a task branch."
fi

if echo "$COMMAND" | grep -Eq 'git +commit'; then
  BRANCH=$(git -C "$CLAUDE_PROJECT_DIR" rev-parse --abbrev-ref HEAD 2>/dev/null)
  if [[ "$BRANCH" == "main" || "$BRANCH" == "master" ]]; then
    block "you are on $BRANCH. Create a task branch such as feat/s1-sign-up first."
  fi
fi

if echo "$COMMAND" | grep -Eq 'git +reset +--hard'; then
  block "git reset --hard discards work. Ask the user before doing this."
fi

# Dropping or wiping a database is never done by an agent.
if echo "$COMMAND" | grep -Eqi 'dbmate +(drop|wait +drop)|drop +database|drop +schema +public'; then
  block "dropping a database or schema is not allowed. Ask the user."
fi

# Anything that talks to a database must talk to the local one.
if echo "$COMMAND" | grep -Eqi '(dbmate|psql|pg_dump|pg_restore)'; then
  if echo "$COMMAND" | grep -Eqi 'rds\.amazonaws|cloudsql|googleapis|\.sql\.goog|sslmode=require|sslmode=verify'; then
    block "this aims at a remote database. Live databases change only through the deploy pipeline."
  fi
fi

if echo "$COMMAND" | grep -Eq 'rm +-[a-zA-Z]*r[a-zA-Z]*f? +(/|~|\$HOME)( |$)'; then
  block "refusing to delete a home or root directory."
fi

exit 0
