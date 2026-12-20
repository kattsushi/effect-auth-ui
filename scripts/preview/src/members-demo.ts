import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import {
  browseMembers,
  memberCopy,
  memberDefaults,
  MemberFilters,
} from "./ui/auth/organization-member-page.ts"
import { OrganizationMembers } from "./ui/auth/organization-members.ts"
import {
  Change,
  Member,
  Members,
  Roles,
  toggleRole,
} from "./ui/auth/organization-membership-client.ts"
import { OrganizationRoles } from "./ui/auth/organization-roles.ts"

const availableRoles = ["editor", "viewer", "reviewer"]
const members = [
  "Alex Morgan",
  "Sam Lee",
  "Maya Chen",
  "Noah Kim",
  "Ana Silva",
  "Omar Diaz",
  "Leah Cruz",
  "Kai Patel",
  "Iris Park",
  "Theo Reed",
  "Nora Bell",
  "Joel West",
  "Lina Shah",
  "Ben Cole",
  "Yuna Ito",
  "Eva Ruiz",
  "Ryan Tran",
  "Eli King",
  "Jade Young",
  "Ari Fox",
  "Milo Lane",
  "Zoe Ali",
  "Ravi Roy",
  "Ada Ross",
  "Max Stone",
  "Leo Lima",
  "Nina Garcia",
].map((name, index) => ({
  name,
  subjectId: `member-${String(index + 1).padStart(2, "0")}`,
  email: `${name.toLowerCase().replace(" ", ".")}@example.test`,
  isOwner: index < 2,
  roles: [availableRoles[index % availableRoles.length]!],
}))

const State = Schema.Struct({
  ...Members.fields,
  filters: MemberFilters,
  open: Schema.String,
  confirm: Schema.NullOr(Change),
  editor: Schema.NullOr(Schema.Struct({ member: Member, selected: Roles })),
})

export function mount(root: HTMLElement): void {
  const Preview = Html.component({
    name: "MembersPreview",
    model: State,
    message: Schema.Union([State, Schema.String]),
  }).make({
    init: () => ({ members, filters: memberDefaults, open: "", confirm: null, editor: null }),
    update: ($, next) => (typeof next === "string" ? { ...$.model, open: next } : next),
    view: (h, state) => {
      const { members, filters, editor, confirm } = state
      const cancel = { ...state, open: "", editor: null, confirm: null }
      if (editor)
        return OrganizationRoles(h, {
          model: {
            busy: false,
            member: editor.member,
            availableRoles,
            selectedRoles: editor.selected,
          },
          actions: {
            cancel,
            toggle: (role, checked) => ({
              ...state,
              editor: { ...editor, selected: toggleRole(editor.selected, role, checked) },
            }),
            save: {
              ...cancel,
              members: members.map((row) =>
                row.subjectId === editor.member.subjectId
                  ? { ...row, roles: editor.selected }
                  : row,
              ),
            },
          },
        })
      const owners = members.filter((row) => row.isOwner).length
      const page = browseMembers(
        h,
        {
          members: members.map((row) => ({
            ...row,
            canChangeOwnership: !row.isOwner || owners > 1,
            canRemove: !row.isOwner,
          })),
          availableRoles,
        },
        filters,
        "en",
        memberCopy,
        !!confirm,
        state.open,
        (id, open) => (open ? id : ""),
        (filters) => ({ ...cancel, filters }),
      )
      return OrganizationMembers(h, {
        toolbar: page.toolbar,
        footer: page.footer,
        messages: page.noMatches ? { empty: memberCopy.noMembers } : undefined,
        model: { ...page.model, busy: false, confirm: confirm ?? undefined },
        actions: {
          editRoles: (id) => {
            const member = members.find((row) => row.subjectId === id)!
            return { ...cancel, editor: { member, selected: member.roles } }
          },
          request: (confirm) => ({ ...cancel, confirm }),
          cancel,
          confirm: {
            ...cancel,
            members:
              confirm?.kind === "remove"
                ? members.filter((row) => row.subjectId !== confirm.subjectId)
                : members.map((row) =>
                    row.subjectId === confirm?.subjectId
                      ? { ...row, isOwner: confirm.kind === "grantOwner" }
                      : row,
                  ),
          },
        },
      })
    },
  })
  BrowserHost.mount(Preview, {}, root).pipe(Layer.launch, Effect.runFork)
}
