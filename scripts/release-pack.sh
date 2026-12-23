#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$1"
pnpm build:demo
for name in core account admin organizations; do
  pnpm --dir "packages/$name" pack --pack-destination "$1"
done
