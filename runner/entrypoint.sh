#!/usr/bin/env bash
set -euo pipefail

# Startup self-check: fail fast if an expected tool is missing from the runner image.
required_tools=(git bash node pnpm curl jq rg python3 tar unzip ssh)
missing=0
for tool in "${required_tools[@]}"; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Flowistry runner image is missing required tool: $tool" >&2
    missing=1
  fi
done
if [ "$missing" -ne 0 ]; then
  exit 1
fi

if [ "${RUNNER_PRINT_TOOL_VERSIONS:-0}" = "1" ]; then
  echo "node $(node --version)"
  echo "pnpm $(pnpm --version)"
  echo "git $(git --version)"
  echo "python3 $(python3 --version 2>&1)"
  echo "docker $(docker --version 2>/dev/null || echo unavailable)"
fi

exec node /opt/flowistry/runner/packages/runtime/dist/index.js
