import { it, vi } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as HtmlPlay from "effect/ui/html/testing/HtmlPlay"
import * as TestHost from "effect/ui/testing/TestHost"
import * as HtmlScene from "effect/ui/html/testing/HtmlScene"
import * as Locator from "effect/ui/testing/Locator"
import {
  createOrganizationMembership,
  Events,
  Load,
  Message,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-membership.ts"
import {
  OrganizationSearchPanel,
  createOrganizationSearchPanel,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-search-panel.ts"
import {
  OrganizationInvitationsPanel,
  createOrganizationInvitationsPanel,
  Request as InvitationsRequest,
  Message as InvitationsMessage,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-invitations-panel.ts"
import {
  OrganizationRoleEditorPanel,
  createOrganizationRoleEditorPanel,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-role-editor-panel.ts"
import { createOrganizationsPanel } from "../../../../registry/ui/effect-auth-ui/organizations/organization-panel.ts"
import {
  Load as FullLoad,
  Message as FullMessage,
  empty,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-state.ts"
import { organizationEs } from "./organization-es.ts"

const button = (name: string) => HtmlLocator.role("button", { name })
const target = { organizationId: "org", name: "Team" }
const data = { organizations: [target], current: null, name: "", slug: "", notice: "" }
const management = {
  target,
  members: [{ subjectId: "person", isOwner: false, roles: [] }],
  availableRoles: ["admin"],
}

it.effect("connects membership without optional panels", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(createOrganizationMembership(), {})
    scene
      .resolve(Load, Message.Done({ data }))
      .expect(button("Select Team · No slug · ID: org"))
      .toExist()
      .expect(button("Create organization"))
      .toExist()
      .click(button("Manage Team · No slug · ID: org"))
      .resolve(Load, Message.Done({ data: { ...data, management } }))
      .expect(button("Search"))
      .toBeAbsent()
      .expect(button("New role"))
      .toBeAbsent()
      .expect(Locator.text("Your invitations"))
      .toBeAbsent()
      .click(button("Edit roles"))
      .click(HtmlLocator.label("admin"))
      .expect(HtmlLocator.label("admin"))
      .toBeChecked()
      .click(button("Cancel"))
      .click(button("Grant ownership"))
      .expect(button("Confirm"))
      .toExist()
  }),
)

it.effect("adds connected children explicitly and keeps the complete localized panel", () =>
  Effect.gen(function* () {
    const panel = createOrganizationMembership({
      search: OrganizationSearchPanel,
      invitations: OrganizationInvitationsPanel,
      roleEditor: OrganizationRoleEditorPanel,
    })
    const scene = yield* HtmlScene.make(panel, {})
    const directory = yield* HtmlScene.make(OrganizationSearchPanel, {
      busy: false,
      availableRoles: [],
    })
    directory.expect(button("Search")).toExist()
    scene
      .resolve(Load, Message.Done({ data }))
      .childEmit(OrganizationSearchPanel, "directory1", Events.Manage({ target }))
      .resolve(Load, Message.Done({ data: { ...data, management } }))
      .expect(button("Grant ownership"))
      .toExist()
      .childEmit(OrganizationRoleEditorPanel, "policy2", Events.Pending({ busy: true }))
      .expect(button("Grant ownership"))
      .toBeDisabled()
      .childEmit(
        OrganizationRoleEditorPanel,
        "policy2",
        Events.Refresh({ keepTarget: true, notice: "Saved" }),
      )
      .resolve(Load, Message.Done({ data: { ...data, management, notice: "Saved" } }))
      .expect(Locator.text("Saved"))
      .toExist()
      .expect(button("Grant ownership"))
      .toBeDisabled(false)
      .childEmit(OrganizationInvitationsPanel, "inbox3", Events.Expired())
      .expect(Locator.text("Sign in to continue. Reload if your session has changed."))
      .toExist()
      .expect(button("Grant ownership"))
      .toBeAbsent()
    const full = yield* HtmlScene.make(
      createOrganizationsPanel({ messages: organizationEs, globalSearch: true, roleEditor: true }),
      {},
    )
    full
      .resolve(
        FullLoad,
        FullMessage.Done({
          data: { ...empty, ...data, inbox: { verified: true, invitations: [] } },
        }),
      )
      .expect(button("Buscar"))
      .toExist()
      .expect(button("Crear organización"))
      .toExist()
      .expect(button("Actualizar invitaciones"))
      .toExist()
  }),
)

it.effect("localizes only installed children, with English fallback for missing keys", () =>
  Effect.gen(function* () {
    const props = { busy: false, target, availableRoles: [] }
    const options = { locale: "es", messages: organizationEs }
    const search = yield* HtmlScene.make(
      createOrganizationSearchPanel({
        locale: "es",
        messages: { search: { search: "Buscar" } },
      }),
      props,
    )
    search
      .expect(button("Buscar"))
      .toExist()
      .expect(HtmlLocator.label("Search by name or ID"))
      .toExist()
    const invitations = yield* HtmlScene.make(createOrganizationInvitationsPanel(options), props)
    const invitation = {
      organizationId: "org",
      organizationName: "Team",
      email: "test@example.test",
      invitationId: "invite",
      roles: [],
      expiresAt: 1000000,
    }
    invitations
      .resolve(
        InvitationsRequest,
        InvitationsMessage.Done({
          data: {
            email: "",
            awaitingCode: false,
            notice: "",
            inbox: { verified: false, invitations: [] },
            management: { target, email: "", selectedRoles: [], invitations: [invitation] },
          },
        }),
      )
      .expect(button("Enviar código de verificación"))
      .toExist()
      .expect(button("Enviar invitación"))
      .toExist()
      .expect(Locator.text("Tus invitaciones"))
      .toExist()
      .expect(Locator.text("Vence el " + new Date(invitation.expiresAt).toLocaleString("es")))
      .toExist()
    const request = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ revision: "r1", actions: [], roles: [] }))
    try {
      const editor = yield* HtmlPlay.make(createOrganizationRoleEditorPanel(options), props)
      yield* editor.expect(button("Nuevo rol")).toExist()
    } finally {
      request.mockRestore()
    }
  }).pipe(Effect.provide(TestHost.layer())),
)

it.effect(
  "clears the previous scope immediately during selection and disables expired sessions",
  () =>
    Effect.gen(function* () {
      const panel = createOrganizationMembership({
        locale: "es",
        messages: { host: { signIn: "Inicia sesión" } },
        search: OrganizationSearchPanel,
      })
      const scene = yield* HtmlScene.make(panel, {})
      scene
        .resolve(Load, Message.Done({ data: { ...data, management } }))
        .click(button("Select Team · No slug · ID: org"))
        .expect(button("Grant ownership"))
        .toBeAbsent()
        .resolve(Load, Message.Done({ data: { ...data, current: target } }))
        .childEmit(OrganizationSearchPanel, "directory2", Events.Expired())
        .expect(Locator.text("Inicia sesión"))
        .toExist()
        .expect(HtmlLocator.label("Organization name"))
        .toBeDisabled()
    }),
)
