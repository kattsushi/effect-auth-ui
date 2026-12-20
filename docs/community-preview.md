# Community preview

Target: a reviewer can install a single feature, inspect the editable integration and try a disposable demo. No domain purchase is required for the first preview. This is a release checklist, not a live deployment.

## Source and packages

- Review the candidate against `master`, including licenses, history and generated files. Never include local databases, test inboxes, installed controls or build caches. Publish only an approved revision, with `master` as the default branch.
- `0.1.0-beta.1` is a release candidate. Generated notes do not imply npm availability. Before release, verify npm scope permissions and version availability for all four packages. Official publishing requires approval of the exact tarballs and the `beta` tag. Enabling automated `unstable` publication is separate. Update the four versions, internal peer ranges and shadcn dependency pins together. Run `node --test --test-name-pattern='beta packages' scripts/registry.test.mjs` to check alignment. Do not publish a Qadi wrapper.
- Before the first source push to [kattsushi/effect-auth-ui](https://github.com/kattsushi/effect-auth-ui), enable private vulnerability reporting on the empty public repository and verify the report form and maintainer notifications. After pushing, verify that `master` is the default branch. Before npm publication, check the repository URL and package directories in all four tarballs.
- From a clean checkout, run `pnpm install --frozen-lockfile --strict-peer-dependencies`, `pnpm check`, `node --test scripts/optional-packages.test.mjs` and `node --test scripts/build-notices.test.mjs`. The packed tests default to a populated offline store. For a cold cache use `EAU_ONLINE_CONSUMERS=1 node --test scripts/optional-packages.test.mjs`. Only the disposable consumers resolve from public npm without a lockfile. Inspect each tarball for its license, declarations and public exports.
- After `pnpm build:demo` and `pnpm --filter ./apps/playground exec playwright install chromium`, run `node --test scripts/external-install.test.mjs`. This online rehearsal uses real upstream controls and substitutes local tarballs for the exact first-party pins in a temporary loopback registry. It tests incremental installation, preservation of local edits, strict compilation, builds and one persistent HTTPS account journey per provider. The UiContext test applies the [documented unused-import fixes](../apps/EXAMPLES.md) only to reviewed file revisions. This does not verify public package availability.
- Release Core and Account before Admin and Organizations, under a prerelease tag. Verify each published version from a fresh consumer before exposing registry entries that depend on it.

## Static site and registry

Start with the host's HTTPS preview address (for example [Cloudflare Workers static assets](https://developers.cloudflare.com/workers/framework-guides/web-apps/astro/)). Use an existing subdomain once the URL needs to be stable. Pick a dedicated domain later, before distributing permanent installation links.

- Build `pnpm docs:build` without installed third-party previews. Generate `pnpm registry:build <empty-directory>` separately. Serve the registry JSON under `/r/` on the same host, preserving nested provider paths. Do not serve source directories or the Stack catalog as that registry.
- Replace the planned public origin in installation snippets and registry configuration with the chosen HTTPS origin before sharing. Check nested JSON URLs return JSON, not an HTML fallback. Test full and granular installs with shadcn in new projects, then confirm reinstall preserves local changes.
- Clear the [third-party notice checklist](../THIRD_PARTY_NOTICES.md) for actual emitted assets. Keep builds containing effectcn controls or styles private until redistribution terms are confirmed. Run `node --test scripts/registry.test.mjs` against the live registries to verify the [Stack catalog and Official CLI compatibility](../registry/README.md#scaffold-a-stack-effect-package-instead).

## Interactive demo

Use a separate origin and a single Node process for [the UiContext example](../apps/EXAMPLES.md). Terminate HTTPS at a trusted same-host reverse proxy forwarding to loopback. Configure the exact `EAU_ORIGIN` and an absolute `EAU_DATABASE` on a private persistent volume. Do not share cookies or databases with the docs host or another demo. Static file hosting alone cannot run this backend.

Before opening signups, enforce request and storage limits, define data retention and reset procedures, restrict administrative access and communicate that visitors should use synthetic data. Never expose the verification inbox, development server or DevTools. Verify sign-in, revocation, tenant boundaries and restart on the candidate host. Leave mail-dependent flows unavailable until delivery is configured.

## Feedback

Ask reviewers which item they installed, what they expected and where the first failure occurred. Request versions and a minimal reproduction, never credentials or session data. For Qadi feedback, test switching organizations and revoking a role with the page open. Server checks remain authoritative even when UI decisions are stale.
