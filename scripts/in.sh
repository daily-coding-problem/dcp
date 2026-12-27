#!/usr/bin/env bash
# Runs a command inside one part of the repository.
# usage: scripts/in.sh <folder> <command> [args...]
set -euo pipefail
cd "$(dirname "$0")/../$1"
shift
exec "$@"
