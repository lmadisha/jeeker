#!/bin/bash
# Runs the command guard. Its rules are in guard_bash.py. If it cannot run, the command is blocked.
python3 "${0%/*}/guard_bash.py" || exit 2
