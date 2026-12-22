#!/usr/bin/env bash
# Runs the pixel art tests with coverage and writes coverage.xml at the repository root.
# Needs a Python environment with tools/pixelart/requirements.txt installed (the repository .venv is used when present).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -x .venv/Scripts/python.exe ]; then
  PY=.venv/Scripts/python.exe
elif [ -x .venv/bin/python ]; then
  PY=.venv/bin/python
else
  PY=python
fi

"$PY" -m pytest tools/pixelart/tests --cov=tools/pixelart --cov-report=xml:coverage.xml --cov-report=term
