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
| Mark.txt | [mark.js 8.11.1](https://github.com/julkue/mark.js/blob/8.11.1/LICENSE) in Pagefind Highlight |
| Svelte.txt | [Svelte 4.2.20](https://unpkg.com/svelte@4.2.20/LICENSE.md) as a reference for Pagefind UI's Svelte 4 marker; exact patch unverified |

## Before distributing a build

Confirm the original copyright notice for `@opsydyn/astro-effect-ui`
1.0.0-next.6 (MIT declaration only), Pagefind's WASM dependencies, decompression
code and other embedded assets, and the exact upstream revisions of the icons.
These notices do not clear those items or effectcn for redistribution.

Review the Stack Effect templates and the third-party code, fonts and styles
actually included in each artifact. Include all required licenses and notices.
This file is not a complete inventory of compiled assets.
