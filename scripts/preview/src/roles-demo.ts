import { RoleChange, type RoleCatalog } from "@effect-auth-ui/organizations"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import { Policy, proposal, selectRole } from "./ui/auth/organization-policy.ts"
import { OrganizationRoleEditor } from "./ui/auth/organization-role-editor.ts"

function role(id: string, actions: string[], editable = true) {
  return { id, actions, editable, inherits: [], effective: actions }
}

const catalog: RoleCatalog = {
  revision: "preview",
  actions: [
    "members.manage",
    "reports.read",
    "projects.read",
    "projects.write",
    "billing.read",
    "billing.write",
    "tickets.read",
    "tickets.write",
  ],
  roles: [
    role("admin", ["members.manage"], false),
    role("member", [], false),
    role("reader", ["reports.read"]),
    {
      ...role("analyst", ["projects.read"]),
      inherits: ["reader"],
      effective: ["projects.read", "reports.read"],
    },
    role("designer", ["projects.read", "projects.write"]),
    role("reviewer", ["projects.read"]),
    role("accountant", ["billing.read", "billing.write"]),
    role("auditor", ["billing.read"]),
    role("support", ["tickets.read", "tickets.write"]),
    role("triage", ["tickets.read"]),
    role("coordinator", ["projects.read", "tickets.write"]),
    role("contractor", ["projects.read", "tickets.read"]),
    role("producer", ["projects.write", "billing.read"]),
    role("recruiter", ["members.manage"]),
  ],
}

const State = Schema.Struct({ policy: Policy, notice: Schema.String })
const Preview = Html.component({ name: "RoleEditorPreview", model: State, message: State }).make({
  init: () => ({ policy: selectRole(catalog), notice: "" }),
  update: (_, next) => next,
  view: (h, { policy, notice }) => {
    const { selectedId, draft, review } = policy
    const editing = { catalog, selectedId, draft }
    return h.div(
      OrganizationRoleEditor<typeof State.Type>(h, {
        model: { ...policy, busy: false },
        actions: {
          select: (id) => ({ policy: selectRole(catalog, id), notice: "" }),
          id: (id) => ({ policy: { ...editing, draft: { ...draft, id } }, notice: "" }),
          toggle: (field, id, checked) => {
            const values = checked
              ? Array.union(draft[field], [id])
              : draft[field].filter((value) => value !== id)
            return { policy: { ...editing, draft: { ...draft, [field]: values } }, notice: "" }
          },
          preview: (kind) => {
            const change = proposal(policy, kind)
            if (!Schema.is(RoleChange)(change))
              return { policy, notice: "Enter a valid role ID. The owner role is reserved." }
            const id = change.kind === "delete" ? change.id : change.role.id
            // Fixed examples, not an evaluation of the proposed inheritance graph.
            const impact =
              id === "reader"
                ? {
                    members: 3,
                    invitations: 1,
                    roles: ["reader", "analyst"],
                    confirmation: "preview",
                  }
                : { members: 0, invitations: 0, roles: [id], confirmation: "preview" }
            return {
              policy: { ...editing, draft: { ...draft, id }, review: { kind, impact } },
              notice: "",
            }
          },
          cancel: { policy: editing, notice: "Review canceled. Your draft is still open." },
          confirm: {
            policy: editing,
            notice: `${review?.kind === "delete" ? "Deletion" : "Save"} simulated. The catalog is unchanged.`,
          },
        },
      }),
      h.output(notice),
    )
  },
})

export function mount(root: HTMLElement): void {
  BrowserHost.mount(Preview, {}, root).pipe(Layer.launch, Effect.runFork)
}
