#!/usr/bin/env bash
# Verify the committed workspace, not uncommitted changes or linked node_modules.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
revision=$(git rev-parse --verify HEAD)
scratch=$(mktemp -d)
scratch=$(cd "$scratch" && pwd -P)
trap 'rm -rf -- "$scratch"' EXIT
export npm_config_cache="$scratch/npm-cache" npm_config_offline=true
export NX_DAEMON=false NX_NO_CLOUD=true ASTRO_TELEMETRY_DISABLED=1
export NX_TUI=false NX_INTERACTIVE=false NX_TASKS_RUNNER_DYNAMIC_OUTPUT=false

# pnpm 11 returns the versioned path; store-dir expects its parent.
store=$(pnpm store path)
export pnpm_config_store_dir="${store%/*}"
echo "Verifying $revision with pnpm $(pnpm --version)"

mkdir "$scratch/repo"
git archive "$revision" | tar -x -C "$scratch/repo"
cd "$scratch/repo"
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR
git init --quiet
test "$(git rev-parse --show-toplevel)" = "$(pwd -P)"
test ! -e node_modules
test "$(pnpm store path)" = "$store"

pnpm install --offline --frozen-lockfile --strict-peer-dependencies --package-import-method=copy
pnpm peers check
test -x .husky/_/pre-commit
pnpm check
mv apps/docs/dist "$scratch/initial"
pnpm docs:build
diff -qr "$scratch/initial" apps/docs/dist

# Nx must build without bootstrapping a second package manager in a fresh HOME.
(
  export HOME="$scratch/empty-home" NX_CACHE_DIRECTORY="$scratch/isolated-cache"
  export pnpm_config_offline=true pnpm_config_verify_deps_before_run=error
  mkdir -p "$HOME"
  mv apps/docs/dist "$scratch/restored"
  node_modules/.bin/nx run docs:build --outputStyle=static | tee "$scratch/cold.log"
  grep -Fq '0/1 hit' "$scratch/cold.log"
  test -s apps/docs/dist/index.html
  test -s apps/docs/dist/404.html
  mv apps/docs/dist "$scratch/cold"
  node_modules/.bin/nx run docs:build --outputStyle=static | tee "$scratch/restore.log"
  grep -Fq '1/1 hit' "$scratch/restore.log"
  diff -qr "$scratch/cold" apps/docs/dist
)

# Reproduce Astro #18839 with linked Starlight files across top-level paths.
(
  case "$scratch" in
    /tmp/*) base=/var/tmp ;;
    *) base=/tmp ;;
  esac
  linked=$(mktemp -d "$base/effect-auth-docs.XXXXXXXX")
  trap 'rm -rf -- "$linked"' EXIT
  mkdir -p "$linked/apps/"{docs,playground,example-uicontext,example-effectcn}
  cp -R apps/playground/src "$linked/apps/playground/"
  mkdir -p "$linked/packages/account/src"
  cp packages/account/src/Account{,Client}.ts "$linked/packages/account/src/"
  mkdir -p "$linked/packages/core/src" "$linked/registry/server/account"
  cp packages/core/src/TransactionGuard.ts "$linked/packages/core/src/"
  cp registry/server/account/{server,mail}.ts "$linked/registry/server/account/"
  cp apps/example-uicontext/{components.json,index.html} "$linked/apps/example-uicontext/"
  for example in example-uicontext example-effectcn; do
    mkdir -p "$linked/apps/$example/src"
    cp "apps/$example/src/"{app.ts,account.css} "$linked/apps/$example/src/"
  done
  cp apps/example-effectcn/components.json "$linked/apps/example-effectcn/"
  mkdir -p "$linked/registry/ui/effect-auth-ui" "$linked/packages/distribution"
  mkdir -p "$linked/scripts"
  cp scripts/build-notices.mjs "$linked/scripts/"
  cp -R licenses LICENSE registry.json "$linked/"
  cp registry/ui/effect-auth-ui/{user-avatar,user-button,settings,theme,theme-switcher,organization-tabs,organization-selector}-{uicontext,effectcn}.ts "$linked/registry/ui/effect-auth-ui/"
  cp -R registry/ui/effect-auth-ui/{uicontext,effectcn,account-views,localization}.ts registry/ui/effect-auth-ui/account "$linked/registry/ui/effect-auth-ui/"
  mkdir -p "$linked/packages/config-typescript"
  cp packages/config-typescript/base.json "$linked/packages/config-typescript/"
  cp packages/distribution/package.json "$linked/packages/distribution/"
  ln -s "$PWD/apps/playground/node_modules" "$linked/apps/playground/node_modules"
  cd apps/docs
  cp -R astro.config.mjs package.json tsconfig.json src "$linked/apps/docs/"
  ln -s "$PWD/node_modules" "$linked/apps/docs/node_modules"
  # pnpm's launcher resolves its store relative to its own path, not the symlink.
  astro="$PWD/node_modules/.bin/astro"
  cd "$linked/apps/docs"
  "$astro" build
  test -s dist/index.html
  test -s dist/404.html
  cmp ../../LICENSE dist/LICENSE
  grep -Fq 'Copyright (c) Pagefind' dist/THIRD_PARTY_NOTICES.txt
  for base in components effectcn; do
    setup="dist/$base/getting-started/index.html"
    auth="dist/$base/authentication/index.html"
    grep -Fq 'https://stack-effect.lloydrichards.dev/builder' "$setup"
    grep -Fq 'src/app.ts' "$setup"
    variant=uicontext
    if [[ "$base" == effectcn ]]; then variant=effectcn; fi
    grep -Fq "pnpm dlx shadcn@latest add @effect-auth-ui/$variant/sign-in @effect-auth-ui/$variant/sign-up @effect-auth-ui/$variant/session" "$setup"
    if grep -Eq "@effect-auth-ui/$variant/(admin|organization)" "$setup"; then
      echo "Unexpected feature in Account setup: $base" >&2
      exit 1
    fi
    grep -Fq 'Checking session…' "$setup"
    grep -Fq 'client-effect-ui/web' "$setup"
    grep -Fq 'src/auth/account/mail.ts' "$auth"
    grep -Fq 'src/server/auth.ts' "$auth"
    grep -Fq 'src/server/TransactionGuard.ts' "$auth"
    grep -Fq 'src/auth/account/server.ts' "$auth"
    grep -Fq 'src/contract/account.ts' "$auth"
    grep -Fq 'src/ui/auth/account/profile.ts' "$auth"
    grep -Fq 'src/ui/auth/account/client.ts' "$auth"
    grep -Fq '../auth/account/server.ts' "$auth"
    grep -Fq '../auth/account/mail.ts' "$auth"
    grep -Fq './TransactionGuard.ts' "$auth"
    grep -Fq 'src/contract/core/AccountClient.ts' "$auth"
    grep -Fq 'src/contract/core/Account.ts' "$auth"
    grep -Fq 'src/web/localization.ts' "$auth"
    grep -Fq 'src/web/account-es.ts' "$auth"
    grep -Fq 'Entrar' "$auth"
    grep -Fq 'node src/start.ts' "$auth"
    if grep -Eq '127\.0\.0\.1:4350|\.\./playground/|\.\./registry/|@effect-auth-ui/core/TransactionGuard|@effect-auth-ui/account/Account|pnpm registry:build' "$setup" "$auth"; then
      echo "Workspace-only instructions in $base onboarding" >&2
      exit 1
    fi
  done
  grep -Fq 'user.image' dist/components/user-button/index.html
  for topic in components effectcn; do
    for guide in theme-switcher theme localization organizations admin admin-panel admin-layout admin-user-list admin-user-details admin-sessions; do
      test -s "dist/$topic/$guide/index.html"
    done
    grep -Fq 'mountThemeSwitcher' "dist/$topic/theme-switcher/index.html"
    grep -Fq 'initializeTheme' "dist/$topic/theme/index.html"
    node --input-type=module - "$topic" <<'JS'
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
const topic = process.argv[2]
const variant = topic === "components" ? "uicontext" : "effectcn"
const read = (slug) => readFileSync(`dist/${topic}/${slug}index.html`, "utf8")
const registry = JSON.parse(readFileSync("../../registry.json", "utf8"))
const items = new Set(registry.items.map(({ name }) => name))
const sidebar = [...read("").matchAll(/<summary\b[^>]*>.*?<\/summary>|<a\b[^>]*>.*?<\/a>|<\/details>/gs)]
  .map(([tag]) => {
    const label = tag.replace(/<[^>]+>/g, "").trim()
    if (tag.startsWith("<a ")) return `${label}:${tag.match(/href="([^"]+)"/)?.[1]}`
    return label || "end"
  })
const expected = ["Features"]
for (const [label, example] of [["Account", "sign-in"], ["Organizations", "organization-membership-panel"], ["Admin", "admin-user-list"]]) {
  const feature = label.toLowerCase()
  const guide = `${feature}-installation`
  expected.push(label, `Overview:/${topic}/${feature}/`, `Installation:/${topic}/${guide}/`)
  assert.ok(sidebar.includes(`Connect Yielded Auth:/${topic}/authentication/`))
  assert.ok(sidebar.includes(`Session:/${topic}/session/`))
  if (feature === "organizations") expected.push(
    `Organizations Panel:/${topic}/organizations-panel/`,
    `Organization Switcher:/${topic}/organization-switcher/`,
    `Organization Tabs:/${topic}/organization-tabs/`,
    `Create Organization:/${topic}/organization-create/`,
    `Organization Members:/${topic}/organization-members/`,
    `Organization Invitations:/${topic}/organization-invitations/`,
    `Invitation Inbox:/${topic}/organization-inbox/`,
    `Email Verification:/${topic}/organization-email-verification/`,
    `Member Roles:/${topic}/organization-roles/`,
    `Role Editor:/${topic}/organization-role-editor/`,
    `Organization Search:/${topic}/organization-search/`,
  )
  if (feature === "admin") expected.push(
    `Admin Panel:/${topic}/admin-panel/`,
    `Admin Layout:/${topic}/admin-layout/`,
    `User List:/${topic}/admin-user-list/`,
    `User Details:/${topic}/admin-user-details/`,
    `User Sessions:/${topic}/admin-sessions/`,
  )
  expected.push("end")
  const overview = read(`${feature}/`).split('class="sl-markdown-content"').at(-1)
  assert.ok(overview.includes(`href="/${topic}/${guide}/"`), `${topic}/${feature}: installation link`)
  const commands = read(`${guide}/`).replace(/<[^>]+>/g, "")
  if (feature !== "account") {
    const policy = feature === "admin" ? "privileges" : "membership"
    assert.ok(commands.includes(`src/auth/${feature}/${policy}.ts`), `${topic}/${guide}: policy source`)
    assert.ok(commands.includes("@qadi/core"), `${topic}/${guide}: Qadi dependency`)
    assert.ok(!commands.includes("@effect-auth-ui/authorization"), `${topic}/${guide}: retired package`)
  }
  const granular = [`${variant}/${example}`]
  if (feature === "organizations") granular.push("organization-membership-server")
  if (feature === "admin") granular.push("admin-directory-server")
  const choices = [[`${variant}/${feature}-full`], [`${variant}/${feature}-panel`], [`${feature}-server`], granular]
  if (feature === "account") choices.push([`${variant}/sign-up`], [`${variant}/session`])
  if (feature === "organizations") {
    for (const part of ["invitations", "role-editor", "search"])
      choices.push([`${variant}/organization-${part}-panel`, `organization-${part}-server`])
  }
  if (feature === "admin") choices.push([`${variant}/admin-sessions`, "admin-sessions-server"], [`${variant}/admin-user-details`, "admin-privileges-server"])
  for (const names of choices) {
    for (const name of names) assert.ok(items.has(name), `Unknown registry item: ${name}`)
    const args = names.map((name) => `@effect-auth-ui/${name}`).join(" ")
    assert.ok(commands.includes(`pnpm dlx shadcn@latest add ${args}`), `${topic}/${guide}: ${args}`)
  }
}
expected.push("end", "Utils")
const start = sidebar.indexOf("Features")
assert.deepEqual(sidebar.slice(start, start + expected.length), expected)
JS
  done
  grep -Fq 'user.image' dist/effectcn/user-button/index.html
  for base in components effectcn; do
    grep -Fq 'href="/reference/"' "dist/$base/index.html"
  done
  for package in core account admin organizations; do
    grep -Fq "href=\"/reference/$package/\"" dist/reference/index.html
    grep -Fq 'href="/reference/"' "dist/reference/$package/index.html"
    grep -Fq "@effect-auth-ui/$package" "dist/reference/$package/index.html"
  done
  for topic in components effectcn; do
    grep -Fq 'example-password' "dist/$topic/sign-in/index.html"
    if grep -Fq '<account-example' "dist/$topic/index.html"; then exit 1; fi
  done
  grep -Fq '@effect-auth-ui/uicontext/sign-in' dist/components/index.html
  grep -Fq '@effect-auth-ui/effectcn/sign-in' dist/effectcn/index.html
  grep -Fq 'starlight-sidebar-topics-dropdown' dist/effectcn/index.html
  for topic in components effectcn; do
    variant=$topic
    if [[ "$topic" == components ]]; then variant=uicontext; fi
    for slug in organization-{create,tabs,members,invitations,inbox,email-verification,roles,role-editor,search} organizations-panel; do
      page="dist/$topic/$slug/index.html"
      item=$slug
      if [[ "$slug" == organization-email-verification ]]; then item=email-verification; fi
      grep -Fq "@effect-auth-ui/$variant/$item" "$page"
      grep -Fq 'id="api"' "$page"
    done
  done
  for page in dist/{components,effectcn}/{sign-in,sign-up,session,user-button,user-avatar,settings,organization-switcher}/index.html; do
    view=$(basename "$(dirname "$page")")
    variant=effectcn
    if [[ "$page" == dist/components/* ]]; then variant=uicontext; fi
    grep -Fq "@effect-auth-ui/$variant/$view" "$page"
    grep -Fq 'id="api"' "$page"
  done
  for page in dist/{components,effectcn}/{,sign-in/,sign-up/,session/,user-button/,user-avatar/,settings/,organization-switcher/}index.html; do
    grep -Fq 'registry add' "$page"
    if grep -Eq '127\.0\.0\.1:4350|python3 -m http.server|pnpm registry:build' "$page"; then
      echo "Contributor commands in $page" >&2
      exit 1
    fi
    node --input-type=module - "$page" <<'JS'
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
const html = readFileSync(process.argv[2], "utf8")
const tabs = [...html.matchAll(/<a [^>]*role="tab"[^>]*>([^<]*)<\/a>/g)]
const overview = /^dist\/(components|effectcn)\/index\.html$/.test(process.argv[2])
assert.deepEqual(tabs.map((match) => match[1].trim()), overview ? ["CLI", "Manual"] : ["Preview", "Code", "CLI", "Manual"])
JS
  done
)

# Dependency directories may be linked to a different checkout.
for cache in node_modules/.vitest-cache apps/{docs,playground}/node_modules/{.astro,.vite,.vite-temp}; do
  if [[ -e "$cache" ]]; then
    echo "Unexpected dependency cache: $cache" >&2
    exit 1
  fi
done
