#!/usr/bin/env bash
# Prints the opinions from the suggestion box, on the host that runs the office. Its arguments go to the read command in the container.
# From another machine: ssh <user>@<host> '~/repos/retroquack/scripts/feedback.sh --since 2026-12-01'
set -euo pipefail

# The body is a function, so an edit to this file while it runs cannot change the run already in progress.
main() {
  cd "$(dirname "$0")/.."
  # -T: no terminal, so the output can be piped, and the command is node itself because npm prints a banner on the standard output.
  docker compose exec -T retroquack node server/src/feedbackCommand.ts "$@"
}

main "$@"
