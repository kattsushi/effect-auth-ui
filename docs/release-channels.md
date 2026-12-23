# Release channels

Run from the root of a fresh disposable CI checkout. Both commands print only the shared version on success. Neither publishes, tags, deploys, or contacts a registry.

- **`unstable` (master → main):** `node scripts/release-channel.mjs unstable 42 '[]'` stamps `0.1.0-beta.1.dev.42` when the on-disk beta is `0.1.0-beta.1`. Supply a positive workflow run number and the complete JSON array of published `v` tags. With `'["v0.1.0-beta.1"]'` the same checkout yields `0.1.0-beta.2.dev.42`. A newer published beta on that X.Y.Z line stops the build. Build packages, registry and docs from the stamped checkout; discard it afterward. Plans and release history remain intact.
- **`beta` (manual production):** after [Nx preparation](releases.md), run `node scripts/release-channel.mjs beta` in the unstamped candidate. This read-only check requires the fixed public group, exact peers and registry pins, no pending plans, and a release body matching the latest changelog entry with registry migration guidance. Use the returned version for all four packages, the docs archive and registry, and prefix it with `v` for the official release tag.

## When does master publish?

Every eligible run builds and validates a fresh site. The unprivileged build runs
`node scripts/release-unstable.mjs <CI-number> <v-tags-json> <absolute-comparison-dir>`
in a disposable checkout. It prints the effective `version`, `publish` decision
and prior `baseline` for Actions. Unlike the offline commands above, this reads
the public npm registry.

- **Same packages:** pack the fixed Nx group at its current common `unstable`
  version. Compare file paths, modes and bytes against SHA-512-verified npm
  tarballs. Reusing the stamp covers package versions, internal peers and generated
  tarball examples, even after beta preparation. Skip the package artifact and
  OIDC job. The current site's registry and `release.json` use that published
  version; the SHA belongs to the new source.
- **Any package changed:** repack and publish all four with the new CI number.
  This includes changes to shipped READMEs, dependencies, code and licenses.
  An initial unstable channel requires existing package metadata with no
  unstable tags or dev history across all four packages.
- **Uncertain:** stop on missing metadata, inconsistent tags, a stale run,
  integrity errors or a changed baseline. Automatic runs queue through publication.
  For partial uploads inspect npm first, then rerun the failed publish job with
  its original artifacts, not a new comparison against mixed tags.

Manual beta always follows the approval and publication path below.

## Enable only after approval

The [Release workflow](../.github/workflows/release.yml) is disabled unless
`RELEASE_ENABLED=true`. This is separate from `ALCHEMY_ENABLED`. Leave both off
until the public package names and initial publication have been approved.

1. Restrict GitHub environments `release-unstable` and `release-beta` to protected
   `master` only. Require independent review and prevent self-approval for
   `release-beta`. Do not give these environments Cloudflare credentials.
2. For all four packages configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)
   for `kattsushi/effect-auth-ui`, `release.yml`, each corresponding environment,
   and direct publishing. Use hosted runners and npm 11.5.1 or newer. If a package
   does not exist yet, arrange an independently approved bootstrap first; do not
   assume OIDC can create a package or supply a long-lived token as a fallback.
3. After enabling releases, successful master push CI triggers `unstable` with
   the CI run number, not the PR number. No Git tag or GitHub Release is created.
   The number may skip. A stale attempt must not roll back an npm channel.
4. For official releases merge the reviewed Nx preparation PR. Choose **Actions →
   Release → Run workflow**, branch `master`, the exact `X.Y.Z-beta.N` and its
   successful **CI** push run ID. Inspect the four tarballs before approval.
   The workflow publishes Core and Account before Admin and Organizations,
   then creates one `vX.Y.Z-beta.N` Git tag and GitHub pre-release with the Nx
   notes and the complete versioned `site.zip`. Approval for `prod` is separate.

Use `@unstable`, `@beta` or an exact version, not semver ordering, to select a
channel. In particular `beta.1.dev.42` sorts after `beta.1` under SemVer.
On first publication npm may also assign `latest` despite the explicit tag.
Subsequent development builds request only `unstable`. After each upload the
workflow checks public metadata for up to ten minutes, waiting for both the
version and its channel tag. It never repeats the upload while waiting. A
conflicting checksum stops publication immediately.

Publishing four packages is not atomic. On failure verify npm versions, integrity
and tags before retrying. Matching uploads are skipped; mismatches stop delivery.
Never move an existing Git tag. Archive restoration requires each previous
GitHub pre-release and its original `site.zip` with a matching SHA-256 digest.
Keep releases and assets intact. Missing assets or insufficient space must stop
promotion rather than silently dropping older sites.

### Registry latency

After local tarball validation, the publisher reads the four public metadata snapshots concurrently with HTTP cache reuse disabled. All snapshots must pass before the first upload. Uploads stay ordered: verify each integrity and channel before publishing the next package. Never retry an upload to work around propagation lag.
