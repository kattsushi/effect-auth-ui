#!/usr/bin/env bash
set -euo pipefail

gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" |
  jq -cs '[.[][] | select(.draft == false) | select(
    (.tag_name | test("^v[0-9]+[.][0-9]+[.][0-9]+-beta[.][0-9]+$")) or
    (.prerelease == false and (.tag_name | test("^v[0-9]+[.][0-9]+[.][0-9]+$")))
  ) | .tag_name] | unique'
