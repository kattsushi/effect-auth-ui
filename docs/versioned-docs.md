# Versioned documentation

Build the same Starlight site for each destination. The docs build uses these Nx inputs:

| Destination | `EAU_DOC_CHANNEL` | `EAU_DOC_VERSION` | `EAU_DOC_BASE` |
| --- | --- | --- | --- |
| Local preview | unset | unset (uses `packages/core/package.json`) | unset |
| Main | `unstable` | `0.1.0-beta.1.dev.42` | unset |
| Latest official release | `beta` | `0.1.0-beta.1` | unset |
| Official archive | `beta` | `0.1.0-beta.1` | `/v/0.1.0-beta.1/` |

Pass the exact package version without `v`. For published release notes, keep passing `EAU_RELEASE_TAGS` as a JSON array of tags such as `["v0.1.0-beta.1"]`. Leave `EAU_STABLE_ONLY` unset for beta releases. The changelog controls release notes, not the archive menu.

Serve each archive's entire output, including assets, Pagefind index, registry (`r/`) and license notices, under its base. Build the latest site separately at `/`. Astro handles base-aware assets and search; prerender middleware scopes literal guide, navigation and preview paths. When introducing a new top-level section, include its literal links in `archiveHtml` or build them with `import.meta.env.BASE_URL`.

Only official builds load `/versions.json` from the origin root. Publish `{ "versions": ["0.1.0-beta.1"] }` in display order, listing only complete official archives. Retained sites read the current list on page load, so they can link to newer archives without rebuilding. Each destination opens its home page. **Latest** returns to `/` even if the manifest cannot load. Main and local previews show the current version without archive destinations.
