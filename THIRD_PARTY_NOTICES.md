# Third-party notices

The [project license](LICENSE) covers original Effect Auth UI code. It does not
replace the terms of third-party components, templates or dependencies.

## UiContext

[UiContext](https://github.com/checkfu/uicontext) provides the controls used
by the UiContext variant. The shadcn registry references external controls.
The Stack Effect catalog includes UiContext source and applies an
`ImportMeta` compatibility edit in `Locale.ts` for the optional `env.DEV` flag.

Keep the following notice with copies or substantial portions of UiContext,
including modified sources and distributed bundles that contain them.

```text
MIT License

Copyright (c) 2026 Checkfu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## effectcn

The effectcn adapter is original Effect Auth UI code. The controls are
installed separately from the [effectcn registry](https://www.effectcn.com/docs/installation).
We have not verified permission to redistribute those controls. Keep previews
and example builds containing effectcn code or styles local until the applicable
terms are confirmed.

## Build outputs

Keep `LICENSE` and `THIRD_PARTY_NOTICES.txt` with each docs, playground or
example build. Installed previews also carry their own notices. In
`installed/uicontext/`, `LICENSE` stays Checkfu's and `PROJECT-LICENSE` is ours.

Run `node --test scripts/*notices*.test.mjs` after installing the workspace.
[The generator](scripts/build-notices.mjs) follows pnpm package links offline.
It covers reviewed client code, generated styles and copied assets, not every
build tool. Recheck the rendered modules and assets when changing dependencies.
StyleX uses its published Meta header and standard MIT terms. Pagefind's
license covers its UI here; the companion notice is retained for context.

### Upstream snapshots

| File in [licenses/](licenses/) | Source and use |
| --- | --- |
| Lucide.txt | [Lucide](https://github.com/lucide-icons/lucide/blob/main/LICENSE) ISC and inherited Feather MIT for Nova icons |
| Tabler.txt | [Tabler](https://github.com/tabler/tabler-icons/blob/master/LICENSE) for Nova theme icons |
| Tailwind.txt | [Tailwind 4.3.3](https://raw.githubusercontent.com/tailwindlabs/tailwindcss/v4.3.3/LICENSE) for Nova's prebuilt CSS |
| Fflate.txt | [Pagefind 1.6.0 gz.js](https://github.com/CloudCannon/pagefind/blob/caf02f74cfc7fc4c27c4c4a1a825f7e6a357cbb8/pagefind_web_js/lib/gz.js) MIT header for fflate in `pagefind.js` and `pagefind-worker.js` |
| PagefindWasm.txt | [Pagefind web license](https://github.com/CloudCannon/pagefind/blob/caf02f74cfc7fc4c27c4c4a1a825f7e6a357cbb8/pagefind_web/LICENSE) and the runtime notices listed below |
| Minicbor.txt | [minicbor 2.3.1](https://docs.rs/crate/minicbor/2.3.1/source/LICENSE.md) Blue Oak Model License 1.0.0 for both English and fallback Pagefind WASM binaries |
| Mark.txt | [mark.js 8.11.1](https://github.com/julkue/mark.js/blob/8.11.1/LICENSE) in Pagefind Highlight |
| Svelte.txt | [Svelte 4.2.20](https://unpkg.com/svelte@4.2.20/LICENSE.md) pinned by the [Pagefind 1.6.0 UI lockfile](https://github.com/CloudCannon/pagefind/blob/caf02f74cfc7fc4c27c4c4a1a825f7e6a357cbb8/pagefind_ui/default/package-lock.json) |

### Pagefind 1.6.0 search runtime

The [web manifest](https://github.com/CloudCannon/pagefind/blob/caf02f74cfc7fc4c27c4c4a1a825f7e6a357cbb8/pagefind_web/Cargo.toml)
and [lockfile](https://github.com/CloudCannon/pagefind/blob/caf02f74cfc7fc4c27c4c4a1a825f7e6a357cbb8/pagefind_web/Cargo.lock)
identify the runtime candidates for the English and fallback WASM files.
We include their notices conservatively, not as proof that every crate survives
optimization. The lockfile also lists build tools and optional features such as
Serde and Borsh that the web build does not request.

- `pagefind_stem` 1.0.0: preserve both the rust-stemmers MIT notice and the
  Snowball binary redistribution terms from [src/lib.rs](https://docs.rs/crate/pagefind_stem/1.0.0/source/src/lib.rs).
- For dual-licensed crates use `LICENSE-MIT` from the locked crates.io archives.
  Group identical texts for bit-set and bit-vec; wasm-bindgen, wasm-bindgen-shared
  and cfg-if; and write-json, once_cell and unicode-ident. Keep unicode-ident's
  `LICENSE-UNICODE` as well. The snapshot lists the individual versions.
- hifijson 0.5.0 declares MIT without a license file. The [upstream MIT text](https://github.com/01mf02/hifijson/blob/91e6e0639e321f7d2d1e28c0eefb4a9fe6dbad33/LICENSE-MIT)
  matches the write-json terms. Keep minicbor's separate Blue Oak license.

On upgrades, verify archive checksums against the upstream lockfile, review
source headers and license files, then update the affected snapshots and
SHA-256 checks in `scripts/build-notices.mjs` together.

### Icons and renderer

All eleven SVG sources match [Nova 0.12.3's icon directory](https://github.com/ocavue/starlight-theme-nova/tree/1e7dda1e77cadce133578f7465d9a55cb7c6d344/packages/starlight-theme-nova/src/icons).
Nova identifies the authors but not the original icon releases. Retain the
Lucide ISC, Feather MIT and Tabler MIT notices; these terms require notices,
not release identifiers.

The [published Astro Effect UI package](https://www.npmjs.com/package/@opsydyn/astro-effect-ui/v/1.0.0-next.6)
declares MIT but supplies no copyright notice. Include its package name,
version, source link and MIT terms. Do not infer an owner or year from the
publisher or borrow a notice from another package in the monorepo. Recheck
the published files on upgrade and preserve any notice supplied by the author.

## Before distributing a build

Review the Stack Effect templates and the third-party code, fonts and styles
actually included in each artifact. Include all required licenses and notices.
This file is not a complete inventory of compiled assets.
