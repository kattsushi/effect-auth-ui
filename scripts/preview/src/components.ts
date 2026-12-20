import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"

// Older example apps may have only the three account views installed.
const controls = import.meta.glob(
  "./ui/auth/{organization-create,user-avatar,user-button,organization-selector,settings,organization-tabs,theme-switcher,theme}.ts",
  { eager: true },
)
const demos = import.meta.glob<{ mount(root: HTMLElement): void }>("./*-demo.ts", { eager: true })
const user = { name: "Alex Morgan", email: "alex@example.test" }

// Scope changes to the preview; never write the documentation site's preference.
function previewTheme(mode: string) {
  const html = document.documentElement
  const dark =
    mode === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : mode === "dark"
  html.dataset["preference"] = mode
  html.classList.toggle("dark", dark)
  html.style.colorScheme = dark ? "dark" : "light"
  html.dispatchEvent(new Event("themechange"))
}

export function previewControl(root: HTMLElement, view: string | null) {
  const demo = demos[`./${view}-demo.ts`]
  if (demo) {
    root.classList.add("directory-demo")
    demo.mount(root)
  } else if (view === "organization-create") {
    const { OrganizationCreate } = controls[
      "./ui/auth/organization-create.ts"
    ] as typeof import("./ui/auth/organization-create.ts")
    const Draft = Schema.Struct({
      name: Schema.String,
      slug: Schema.String,
      submitted: Schema.String,
    })
    const Create = Html.component({ name: "CreatePreview", model: Draft, message: Draft }).make({
      init: () => ({ name: "", slug: "", submitted: "" }),
      update: (_, next) => next,
      view: (h, draft) =>
        h.div(
          OrganizationCreate(h, {
            model: { ...draft, busy: false },
            actions: {
              name: (name) => ({ ...draft, name, submitted: "" }),
              slug: (slug) => ({ ...draft, slug, submitted: "" }),
              create: { ...draft, submitted: draft.name.trim() },
            },
          }),
          h.output(draft.submitted ? `Preview: ${draft.submitted}` : ""),
        ),
    })
    BrowserHost.mount(Create, {}, root).pipe(Layer.launch, Effect.runFork)
  } else if (view === "theme") {
    const { mountAppearance } = controls[
      "./ui/auth/theme.ts"
    ] as typeof import("./ui/auth/theme.ts")
    mountAppearance(root, false, previewTheme)
  } else if (view === "theme-switcher") {
    const { mountThemeSwitcher } = controls[
      "./ui/auth/theme-switcher.ts"
    ] as typeof import("./ui/auth/theme-switcher.ts")
    // PreviewFrame updates the colors; reset the initial tab when Nova changes.
    const docs = window.frameElement?.ownerDocument.documentElement
    const mount = () =>
      mountThemeSwitcher(root, {
        value: docs?.dataset["theme"] ?? "system",
        onChange: previewTheme,
      })
    let unmount = mount()
    if (docs) {
      const observer = new MutationObserver(() => {
        unmount()
        unmount = mount()
      })
      observer.observe(docs, { attributeFilter: ["data-theme"] })
      window.addEventListener("pagehide", () => observer.disconnect(), { once: true })
    }
  } else if (view === "organization-tabs" || view === "settings") {
    previewTabs(root, view)
  } else if (view === "user-avatar") {
    const { UserAvatar } = controls[
      "./ui/auth/user-avatar.ts"
    ] as typeof import("./ui/auth/user-avatar.ts")
    const Avatar = Html.component({
      name: "AvatarPreview",
      model: Schema.Struct({}),
      message: Schema.Never,
    }).make({
      init: () => ({}),
      update: ($) => $.model,
      view: (h) => UserAvatar(h, user),
    })
    BrowserHost.mount(Avatar, {}, root).pipe(Layer.launch, Effect.runFork)
  } else if (view === "user-button" || view === "organization-switcher") {
    const output = document.createElement("output")
    root.after(output)
    const onPick = (id: string) => {
      output.textContent = "Selected: " + id
    }
    if (view === "user-button") {
      const { mountUserButton } = controls[
        "./ui/auth/user-button.ts"
      ] as typeof import("./ui/auth/user-button.ts")
      mountUserButton(root, {
        label: "Account",
        user,
        signOut: "Sign out",
        onPick,
        items: [
          { id: "settings", label: "Settings" },
          { id: "organizations", label: "Organizations" },
          { id: "admin", label: "Admin" },
        ],
      })
    } else {
      const { mountOrganizationSelector } = controls[
        "./ui/auth/organization-selector.ts"
      ] as typeof import("./ui/auth/organization-selector.ts")
      mountOrganizationSelector(root, {
        label: "Alex Morgan",
        current: "personal",
        onPick,
        items: [
          { id: "personal", label: "Alex Morgan" },
          { id: "org:design", label: "Design team" },
          { id: "create", label: "Create organization" },
          { id: "manage", label: "Manage organizations" },
        ],
      })
    }
  } else return false
  return true
}

// Like the example apps, navigate within the host (here the preview frame).
// The URL selects both the active trigger and its associated section on reload.
function previewTabs(root: HTMLElement, view: "settings" | "organization-tabs") {
  const sections =
    view === "settings"
      ? ([
          ["Account", "Alex Morgan · alex@example.test", "User avatar", "user-avatar"],
          ["Security", "Current session · Signed in as alex@example.test", "Session", "session"],
          [
            "Organizations",
            "Design team · Owner",
            "Organization switcher",
            "organization-switcher",
          ],
        ] as const)
      : ([
          [
            "Settings",
            "Design team · @design-team",
            "Organization settings",
            "organizations-panel",
          ],
          ["People", "Alex Morgan · Owner", "Manage members", "organization-members"],
          [
            "Roles",
            "Analyst · Inherits report access from Reader",
            "Edit roles",
            "organization-role-editor",
          ],
        ] as const)
  const section = new URLSearchParams(location.search).get("section")
  const [title, summary, action, slug] =
    sections.find(([label]) => label.toLowerCase() === section) ?? sections[0]
  const current = title.toLowerCase()
  const items = sections.map(([label]) => {
    const id = label.toLowerCase()
    return { id, label, href: `?view=${view}&section=${id}` }
  })
  const panel = document.createElement("section")
  panel.id = "section-preview"
  const heading = document.createElement("h2")
  heading.textContent = title
  const details = document.createElement("p")
  details.textContent = summary
  const link = document.createElement("a")
  const topic = location.pathname.includes("/effectcn/") ? "effectcn" : "components"
  link.href = `/${topic}/${slug}/`
  link.target = "_top"
  link.textContent = action
  panel.append(heading, details, link)
  root.after(panel)
  if (view === "settings") {
    const { mountSettings } = controls[
      "./ui/auth/settings.ts"
    ] as typeof import("./ui/auth/settings.ts")
    mountSettings(root, {
      label: "Settings",
      current,
      items,
      onPick: (href) => location.assign(href),
    })
  } else {
    const { mountOrganizationTabs } = controls[
      "./ui/auth/organization-tabs.ts"
    ] as typeof import("./ui/auth/organization-tabs.ts")
    mountOrganizationTabs(root, {
      label: "Design team",
      current,
      items,
      onPick(id) {
        const item = items.find((item) => item.id === id)
        if (item && id !== current) location.assign(item.href)
      },
    })
    requestAnimationFrame(() =>
      root.querySelector('[role="tabpanel"]:not([hidden])')?.setAttribute("aria-owns", panel.id),
    )
  }
}
