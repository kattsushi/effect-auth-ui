#!/usr/bin/env bash
set -euo pipefail
case "$GITHUB_EVENT_NAME" in
  workflow_run)
    channel=unstable
    run=$(jq -ec .workflow_run "$GITHUB_EVENT_PATH") ;;
  workflow_dispatch)
    channel=beta
    id=$(jq -er .inputs.run_id "$GITHUB_EVENT_PATH")
    [[ $id =~ ^[1-9][0-9]*$ ]]
    run=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$id")
    jq -e --arg id "$id" --arg sha "$GITHUB_SHA" '(.id|tostring) == $id and .head_sha == $sha' <<< "$run" >/dev/null ;;
  *) exit 1 ;;
esac
jq -e --arg repo "$GITHUB_REPOSITORY" '
  .name == "CI" and .path == ".github/workflows/ci.yml" and .head_repository.full_name == $repo and
  .event == "push" and .head_branch == "master" and .status == "completed" and .conclusion == "success" and
  (.head_sha | test("^[a-f0-9]{40}$")) and (.run_number | tostring | test("^[1-9][0-9]*$"))' <<< "$run" >/dev/null
jq -r '"sha=\(.head_sha)\nnumber=\(.run_number)"' <<< "$run"
echo "channel=$channel"
