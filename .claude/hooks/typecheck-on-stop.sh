#!/bin/bash
# Runs the TypeScript Stop hook and passes its exit status back to Claude.
exec python3 "${0%/*}/typecheck_on_stop.py"
