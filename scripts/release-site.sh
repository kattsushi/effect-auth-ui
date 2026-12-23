#!/usr/bin/env bash
# Run only in a clean disposable build job. No publishing credentials.
set -euo pipefail
out=$1
export EAU_DOC_VERSION=$2 EAU_DOC_CHANNEL=$3 EAU_RELEASE_TAGS=$4
version=$EAU_DOC_VERSION
mkdir -p "$out/packages" "$out/official"
case "${PUBLISH-true}:$EAU_DOC_CHANNEL" in
  true:beta|true:unstable) bash scripts/release-pack.sh "$out/packages" ;;
  false:unstable) ;;
  *) echo "Invalid publish decision" >&2; exit 1 ;;
esac
node --test --test-name-pattern='beta packages' scripts/registry.test.mjs
pnpm registry:build "$out/r"
cmp registry.json "$out/r/registry.json"
cp LICENSE "$out/r/"
if [[ $EAU_DOC_CHANNEL == beta ]]; then
  EAU_RELEASE_TAGS=$(jq -c --arg v "v$version" '. + [$v] | unique' <<< "$EAU_RELEASE_TAGS")
  export EAU_RELEASE_TAGS
fi
pnpm docs:build
cp -R apps/docs/dist "$out/site"
cp -R "$out/r" "$out/site/r"
jq -n --arg sha "$SOURCE_SHA" --arg v "$version" '{sha:$sha,version:$v}' > "$out/site/release.json"
if [[ $EAU_DOC_CHANNEL == beta ]]; then
  EAU_DOC_BASE="/v/$version/" pnpm docs:build
  cp -R "$out/r" apps/docs/dist/r
  python3 scripts/release-archive.py pack "$version" apps/docs/dist "$out/official/site.zip"
  cp docs/release-notes.md "$out/official/"
  jq '{versions: map(.[1:]) | sort_by(split("-beta.") | [ (.[0]|split(".")|map(tonumber)), (.[1]|tonumber) ]) | reverse}' <<< "$EAU_RELEASE_TAGS" > "$out/site/versions.json"
  jq -e --arg v "$version" '.versions[0] == $v' "$out/site/versions.json" >/dev/null
  for v in $(jq -r '.versions[]' "$out/site/versions.json"); do
    file="$out/official/site.zip"
    if [[ $v != "$version" ]]; then
      file="$out/$v.zip"
      gh release download "v$v" --pattern site.zip --output "$file"
      digest=$(gh api "repos/$GITHUB_REPOSITORY/releases/tags/v$v" --jq '.assets[] | select(.name=="site.zip") | .digest')
      [[ $digest == "sha256:$(sha256sum "$file" | cut -d' ' -f1)" ]]
    fi
    python3 scripts/release-archive.py restore "$v" "$file" "$out/site/v"
  done
fi
# Validate the complete assembled tree and quotas before publishing anything.
cp -R "$out/site" "$out/check"
node --input-type=module - "$out/check" <<'JS'
import {prepareSite} from './scripts/prepare-site.mjs'
await prepareSite(process.argv[2], process.env.EAU_DOC_CHANNEL === 'beta' ? 'prod' : 'main', 'https://check.example.workers.dev')
JS
