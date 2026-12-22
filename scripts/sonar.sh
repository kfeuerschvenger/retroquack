#!/usr/bin/env bash
# Runs the coverage reports, then the SonarQube scanner in Docker.
# Needs SONAR_TOKEN in the environment and a SonarQube server reachable from the container (SONAR_HOST_URL, default http://host.docker.internal:9000).
# Pass SKIP_COVERAGE=1 to reuse the reports of a previous `npm run coverage`.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${SONAR_TOKEN:?Set SONAR_TOKEN to a SonarQube analysis token before running this script}"

if [ "${SKIP_COVERAGE:-0}" != "1" ]; then
  npm run coverage
fi

MSYS_NO_PATHCONV=1 docker run --rm \
  -e SONAR_HOST_URL="${SONAR_HOST_URL:-http://host.docker.internal:9000}" \
  -e SONAR_TOKEN \
  -v "$(pwd -W 2>/dev/null || pwd):/usr/src" \
  sonarsource/sonar-scanner-cli "$@"
