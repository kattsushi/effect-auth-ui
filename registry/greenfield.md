# Build a standalone consumer

Start with **Membership** to check the browser installation without an Account,
Admin or Organizations npm package. Then add full features to the same app.
Use one style per directory. No files from `apps/playground` are needed.

This is a **local preview**, not a published npm installation. Use Node 26,
pnpm 11.20.0 and two terminals on the same machine. The CLI fetches external
controls, so you need network access even with a local registry.

## 1. Serve a disposable registry

In the repository root, build Core, Account, Admin, Organizations and the registry. The small Node step
replaces only unpublished `0.1.0-beta.1` dependencies in the temporary **item** files.
It leaves upstream controls and the repository manifest alone.

```sh
set -eu
pnpm install --frozen-lockfile
pnpm build:demo
preview=$(mktemp -d)
mkdir "$preview/packages"
pnpm --filter @effect-auth-ui/core --filter @effect-auth-ui/account \
  --filter @effect-auth-ui/admin --filter @effect-auth-ui/organizations \
  pack --pack-destination "$preview/packages"
pnpm registry:build "$preview/r"
node --input-type=module - "$preview" <<'JS'
import { accessSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
const root = resolve(process.argv[2])
const { version } = JSON.parse(readFileSync('packages/core/package.json', 'utf8'))
for (const file of globSync('**/*.json', { cwd: `${root}/r` })) {
  if (file === 'registry.json') continue
  const path = `${root}/r/${file}`
  const item = JSON.parse(readFileSync(path, 'utf8'))
  if (!item.dependencies) continue
  item.dependencies = item.dependencies.map(spec => {
    const match = /^@effect-auth-ui\/([a-z-]+)@(.+)$/.exec(spec)
    if (!match) return spec
    if (match[2] !== version) throw new Error(`Unexpected pin: ${spec}`)
    const tarball = `${root}/packages/effect-auth-ui-${match[1]}-${version}.tgz`
    accessSync(tarball)
    return `file:${tarball}`
  })
  writeFileSync(path, JSON.stringify(item))
}
JS
python3 -m http.server 4350 --bind 127.0.0.1 --directory "$preview/r"
```

Keep the temporary directory for reinstalls. The consumer lockfile refers to
local tarballs. Do not publish it or serve this mirror to other machines.

## 2. Create the app outside the repository

In a second terminal, start a new directory. Use a fresh one for each style.

```sh
mkdir my-auth-app && cd my-auth-app
mkdir src
printf '%s\n' '{"name":"my-auth-app","private":true,"type":"module","packageManager":"pnpm@11.20.0"}' > package.json
printf '%s\n' 'autoInstallPeers: false' 'strictPeerDependencies: true' > pnpm-workspace.yaml
pnpm add -E effect@4.2.1
pnpm add -DE typescript@7.0.2 vite@8.4.2
printf '%s\n' '<div id="app"></div><script type="module" src="/src/main.ts"></script>' > index.html
```

Save `tsconfig.json`:

```json
{
  "include": ["src"],
  "compilerOptions": {
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "paths": { "@/*": ["./src/*"] },
    "types": ["vite/client"],
    "strict": true,
    "exactOptionalPropertyTypes": true,
    "allowImportingTsExtensions": true,
    "noEmit": true
  }
}
```

### UiContext

Save the [UiContext `components.json`](./README.md#uicontext), then run:

```sh
style=uicontext
pnpm add -E @stylexjs/stylex@0.19.2
pnpm add -DE @stylexjs/unplugin@0.19.2 unplugin@2.3.11
printf '%s\n' ':root { color-scheme: light dark; }' > src/styles.css
printf '%s\n' 'import "./styles.css"' > src/main.ts
```

Save `vite.config.mjs`:

```js
import stylex from "@stylexjs/unplugin/vite"
export default {
  plugins: [stylex({ lightningcssOptions: { targets: {} } })],
  resolve: { alias: { "@": `${process.cwd()}/src` } },
}
```

### effectcn

Save the [effectcn `components.json` and package imports](./README.md#effectcn).
Then run:

```sh
style=effectcn
pnpm add -DE tailwindcss@4.3.5 @tailwindcss/vite@4.3.5
mkdir src/styles
printf '%s\n' '@import "tailwindcss";' > src/styles/tailwind.css
printf '%s\n' 'import "./styles/tailwind.css"' > src/main.ts
```

Save `vite.config.mjs`:

```js
import tailwindcss from "@tailwindcss/vite"
export default { plugins: [tailwindcss()] }
```

## 3. Install and build Membership

Use the same terminal so `$style` selects the installed adapter. The TypeScript
entry is identical for both variants. Append after the stylesheet import:

```sh
pnpm dlx shadcn@4.24.1 add "@effect-auth-ui/$style/organization-membership-panel"
cat >> src/main.ts <<'TS'
import { mountOrganizationMembership } from "./ui/auth/organization-membership.ts"
mountOrganizationMembership()
TS
pnpm peers check
pnpm exec tsc -p .
pnpm exec vite build
```

Look for `src/ui/auth/organization-membership.ts` alongside the editable views.
There is no `src/auth/` yet. This builds the UI, not a logged-in session:
a running panel needs a same-origin [Membership API](./README.md#connect-the-server).

## 4. Grow the installation

You can start with Account instead of Membership. After step 2, use the same
`$style` and run only the command you need, from the app root:

```bash
# Start with the Account UI and Yielded Auth server files.
pnpm dlx shadcn@4.24.1 add "@effect-auth-ui/$style/account-full"
# Later: add memberships and Qadi checks without the role editor or invitations.
pnpm dlx shadcn@4.24.1 add "@effect-auth-ui/$style/organization-membership-panel" @effect-auth-ui/organization-membership-server
# Replace the membership mount and routes with the full feature when needed.
pnpm dlx shadcn@4.24.1 add "@effect-auth-ui/$style/organizations-full"
# Admin is independent of Organizations.
pnpm dlx shadcn@4.24.1 add "@effect-auth-ui/$style/admin-full"
```

`shadcn add` follows `registryDependencies` for editable files and installs the
npm `dependencies` in the same command. No separate `pnpm add` for our packages:
Account needs Account, membership adds Core and Organizations, Admin needs Core
and Admin. The full Organizations UI also uses Account for verification. Your
app still supplies its database driver, persistence and delivery service.

For UiContext, check [strict imports](./README.md#strict-uicontext-installs) if
`tsc` reports TS6133. Use `--dry-run` before expanding an existing project.

### Alternative: install all three together

Try editing a comment in `src/ui/auth/organization-members.ts` before adding
features. Decline overwrite prompts, then check your diff. `-y` alone does not
protect edits. This example selects all three features for the same project:

```sh
pnpm dlx shadcn@4.24.1 add "@effect-auth-ui/$style/account-full" \
  "@effect-auth-ui/$style/admin-full" "@effect-auth-ui/$style/organizations-full"
pnpm peers check
pnpm exec tsc -p .
```

The CLI does not change the panel you mounted. Keep the CSS import and replace
the rest of `src/main.ts` with the following. Load each URL directly or reload
after changing the hash. Run `pnpm exec vite build` again.

```ts
import { mountAccount } from "./ui/auth/account/mount.ts"
import { mountAdmin } from "./ui/auth/admin-mount.ts"
import { mountOrganizations } from "./ui/auth/organization-mount.ts"

if (location.hash === "#admin") mountAdmin()
else if (location.hash === "#organizations") mountOrganizations()
else mountAccount()
```

Keep `src/auth/` out of the browser entry. On the server, share the pure
[Account profile](./README.md#share-a-profile-between-the-account-panel-and-server),
provide live sessions and application data, and connect the
[Admin](./README.md#admin-backend-and-full-installation) and
[Organizations](./README.md#connect-the-server) routes. Installing files does
not provision a database, grant an administrator or start an HTTP listener.

## Check the installed composition

- In `src/ui/auth/account/profile.ts` and `client.ts`, check that the Yielded
  contract and browser client use the same profile. In `src/auth/account/server.ts`,
  use that profile with `makeAccountServer` and wire up `verifyExistingEmail`.
- In `src/auth/admin/privileges.ts` and `src/auth/organizations/membership.ts`,
  review the permissions and role definitions resolved with `@qadi/core`.
  Test with both an allowed user and a denied user before exposing the routes.
- The peer, type and build checks above do not exercise sign-in, persistence or
  authorization. They also do not verify the separate [Stack Effect catalog](./README.md#verify-distribution).
