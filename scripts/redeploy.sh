#!/usr/bin/env sh
# Pulls main and rebuilds the office on the host that runs it.
# From another machine: ssh <user>@<host> '~/repos/retroquack/scripts/redeploy.sh'
set -eu

# The body is a function, so a pull that changes this file cannot change the run already in progress.
main() {
  cd "$(dirname "$0")/.."
  git pull --ff-only
  docker compose up -d --build
  docker image prune -f
  docker compose ps
}

main "$@"
