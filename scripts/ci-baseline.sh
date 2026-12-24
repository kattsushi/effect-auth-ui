#!/usr/bin/env bash
# No output means full verification. Never use artifacts or a partial API response.
set -euo pipefail
[[ ${GITHUB_RUN_NUMBER:-} =~ ^[1-9][0-9]*$ ]] || exit 0
api="repos/$GITHUB_REPOSITORY/actions"
runs=$(gh api "$api/workflows/ci.yml/runs?branch=master&event=push&status=success&per_page=10") || exit 0
candidates=$(jq -sr --arg repo "$GITHUB_REPOSITORY" --argjson current "$GITHUB_RUN_NUMBER" '
  def positive: type == "number" and . > 0 and . == floor and . < 9007199254740992;
  select(length == 1) | .[0].workflow_runs | arrays |
  select(all(.[];
    .name == "CI" and .path == ".github/workflows/ci.yml" and
    .repository.full_name == $repo and .head_repository.full_name == $repo and
    .event == "push" and .head_branch == "master" and
    .status == "completed" and .conclusion == "success" and
    (.id | positive) and (.run_attempt | positive) and (.run_number | positive) and
    (.head_sha | test("^[a-f0-9]{40}\\z")))) |
  select(length == (unique_by(.run_number) | length)) |
  select(length == (unique_by(.id) | length)) |
  sort_by(.run_number) | reverse[] | select(.run_number < $current) |
  [.id, .run_attempt, .head_sha] | @tsv' <<< "$runs") || exit 0

while read -r id attempt sha; do
  [[ -n $id ]] || exit 0
  jobs=$(gh api "$api/runs/$id/attempts/$attempt/jobs") || exit 0
  full=$(jq -ser --argjson id "$id" --argjson attempt "$attempt" --arg sha "$sha" '
    def passed: .status == "completed" and .conclusion == "success";
    def checked($job; $step):
      map(select(.name == $job)) |
      length == 1 and (.[0].steps | map(select(.name == $step)) |
        length == 1 and (.[0] | passed));
    select(length == 1) | .[0] | select(.total_count == 5) | .jobs | arrays |
    select(length == 5 and all(.[];
      .run_id == $id and .run_attempt == $attempt and .head_sha == $sha)) |
    if all(.[]; passed) and
      checked("plan"; "Select verification scope") and
      checked("workspace"; "Check full workspace with Nx") and
      checked("packages"; "Test packed npm consumers") and
      checked("browser"; "Install external shadcn consumers") and
      checked("browser"; "Run browser journeys") and
      checked("verify"; "Verify planned jobs")
    then "full" else "incomplete" end' <<< "$jobs") || exit 0
  [[ $full == full ]] || continue
  git merge-base --is-ancestor "$sha" HEAD || exit 0
  echo "base=$sha"
  exit 0
done <<< "$candidates"
