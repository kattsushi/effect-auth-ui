import { createRequire } from "node:module"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { writeNotices } from "../../scripts/build-notices.mjs"
import effectUi from "@opsydyn/astro-effect-ui"
import stylex from "@stylexjs/unplugin/vite"
import starlight from "@astrojs/starlight"
import { defineConfig } from "astro/config"
import starlightSidebarTopics from "starlight-sidebar-topics"
import starlightThemeNova from "starlight-theme-nova"

// Astro #18839: linked components on a different top-level path lose their
// compile metadata. Keep virtual IDs absolute without changing relative imports.
const docsDir = fileURLToPath(new URL(".", import.meta.url))
const nova = import.meta.resolve("starlight-theme-nova")
const linkedDirs = [
  fileURLToPath(import.meta.resolve("@astrojs/starlight")),
  fileURLToPath(nova),
  fileURLToPath(import.meta.resolve("starlight-sidebar-topics-dropdown/TopicsDropdown.astro")),
  createRequire(nova).resolve("astro-theme-toggle"),
]
  .map((entry) => dirname(entry) + "/")
  .filter((dir) => dir.split("/")[1] !== docsDir.split("/")[1])

const linkedStarlight = {
  name: "linked-starlight",
  apply: "build",
  enforce: "pre",
  resolveId(id, importer) {
    if (linkedDirs.some((dir) => importer?.startsWith("/@fs" + dir))) {
      return this.resolve(id, importer.slice("/@fs".length), { skipSelf: true })
    }
    if (!id.includes(".astro?astro&")) return
    if (linkedDirs.some((dir) => id.startsWith(dir))) return "/@fs" + id
  },
}

function componentGroups(topic) {
  const page = (slug) => `${topic}/${slug}`
  const features = [
    { label: "Account", items: [] },
    {
      label: "Organizations",
      items: [
        "organizations-panel",
        "organization-switcher",
        "organization-tabs",
        "organization-create",
        "organization-members",
        "organization-invitations",
        "organization-inbox",
        "organization-email-verification",
        "organization-roles",
        "organization-role-editor",
        "organization-search",
      ],
    },
    {
      label: "Admin",
      items: [
        "admin-panel",
        "admin-layout",
        "admin-user-list",
        "admin-user-details",
        "admin-sessions",
      ],
    },
  ].map(({ label, items }) => {
    const slug = label.toLowerCase()
    return {
      label,
      items: [
        { label: "Overview", slug: page(slug) },
        { label: "Installation", slug: page(`${slug}-installation`) },
        ...items.map(page),
      ],
    }
  })
  return [
    { label: "Introduction", slug: topic },
    { label: "Installation", slug: page("getting-started") },
    { label: "Connect Yielded Auth", slug: page("authentication") },
    {
      label: "Components",
      items: [
        { label: "Auth", items: ["sign-in", "sign-up", "session"].map(page) },
        { label: "User", items: ["user-avatar", "user-button", "settings"].map(page) },
      ],
    },
    { label: "Features", items: features },
    { label: "Utils", items: ["theme-switcher", "theme", "localization"].map(page) },
  ]
}

export default defineConfig({
  base: process.env.EAU_DOC_BASE ?? "/",
  cacheDir: "./.cache/astro",
  // Preserve light-dark() so Starlight's theme controls the island's color scheme.
  vite: {
    cacheDir: ".cache/vite",
    plugins: [
      stylex({ lightningcssOptions: { targets: {} } }),
      ...(linkedDirs.length ? [linkedStarlight] : []),
    ],
  },
  integrations: [
    effectUi(),
    {
      name: "registry-origin",
      hooks: {
        "astro:config:setup": ({ injectScript }) =>
          injectScript(
            "page",
            'import { applyRegistryOrigin } from "/src/components/registry-origin.ts"; applyRegistryOrigin()',
          ),
      },
    },
    {
      name: "build-notices",
      hooks: { "astro:build:done": ({ dir }) => writeNotices("docs", fileURLToPath(dir)) },
    },
    starlight({
      title: "Effect Auth UI",
      customCss: ["./src/styles/identity.css"],
      logo: { src: "./src/assets/identity.svg", alt: "" },
      components: {
        PageTitle: "./src/components/PageTitle.astro",
        Sidebar: "./src/components/Sidebar.astro",
        Hero: "./src/components/Landing.astro",
        ThemeSelect: "./src/components/ThemeSelect.astro",
      },
      plugins: [
        starlightThemeNova({
          nav: [
            { label: "Components", href: "/#components" },
            { label: "Roadmap", href: "/roadmap/" },
            { label: "Release notes", href: "/releases/" },
            { label: "Docs", href: "/components/" },
          ],
        }),
        starlightSidebarTopics(
          [
            {
              id: "uicontext",
              label: "UiContext",
              link: "/components/",
              items: componentGroups("components"),
            },
            {
              label: "effectcn",
              link: "/effectcn/",
              items: componentGroups("effectcn"),
            },
          ],
          { topics: { uicontext: ["/reference", "/reference/**", "/releases", "/releases/**"] } },
        ),
      ],
      // Keep code styles with the page when Astro omits the external CSS asset.
      expressiveCode: { emitExternalStylesheet: false },
    }),
  ],
})
