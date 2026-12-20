import { expect, it, vi } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import * as Html from "effect/ui/html/Html"
import * as HtmlCommand from "effect/ui/html/HtmlCommand"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as HtmlScene from "effect/ui/html/testing/HtmlScene"
import * as Locator from "effect/ui/testing/Locator"
import { organizationEs } from "./organization-es.ts"
import type { OrganizationLocalization } from "./organization-host.ts"
import { Organizations } from "../../../../registry/ui/effect-auth-ui/organizations/organizations.ts"

import { Events } from "../../../../registry/ui/effect-auth-ui/organizations/organization-membership.ts"
import { createOrganizationsPanel } from "../../../../registry/ui/effect-auth-ui/organizations/organization-panel.ts"
import {
  Load,
  Message as Full,
  empty,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-state.ts"
import {
  createOrganizationInvitationsPanel,
  Message as Standalone,
  Request,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-invitations-panel.ts"
import * as client from "../../../../registry/ui/effect-auth-ui/organizations/organization-invitation-client.ts"

const Message = UiSchema.TaggedEnum({
  Email: { value: Schema.String },
  Toggle: { role: Schema.String, checked: Schema.Boolean },
  Invite: {},
  Revoke: { id: Schema.String },
  Accept: { id: Schema.String },
  Reject: { id: Schema.String },
  Resend: { id: Schema.String },
  Refresh: {},
  Request: {},
  Complete: {},
  Cancel: {},
  Other: {},
})
const invitation = {
  invitationId: "invite-1",
  organizationId: "org-1",
  organizationName: "Studio",
  email: "recipient@example.test",
  roles: ["billing"],
  expiresAt: 1900000000000,
}
function host(
  { busy = false, verified = true, empty = false, manage = true } = {},
  { locale, messages }: OrganizationLocalization = {},
) {
  const invitations = empty ? [] : [invitation]
  return Html.component({
    name: "InvitationHost",
    props: Schema.Struct({}),
    message: Message,
    model: Schema.Struct({
      email: Schema.String,
      selectedRoles: Schema.Array(Schema.String),
      awaitingCode: Schema.Boolean,
      notice: Schema.String,
    }),
  }).make({
    init: () => ({ email: "", selectedRoles: [], awaitingCode: false, notice: "" }),
    update: ({ model }, message) => {
      switch (message._tag) {
        case "Email":
          return { ...model, email: message.value }
        case "Toggle":
          return {
            ...model,
            selectedRoles: message.checked
              ? [...model.selectedRoles, message.role]
              : model.selectedRoles.filter((role) => role !== message.role),
          }
        case "Invite":
          return { ...model, notice: `Invite ${model.email} (${model.selectedRoles.join(", ")})` }
        case "Revoke":
        case "Reject":
        case "Resend":
        case "Accept":
          return { ...model, notice: `${message._tag} ${message.id}` }
        default:
          return { ...model, awaitingCode: message._tag === "Request", notice: message._tag }
      }
    },
    view: (h, model) =>
      h.div(
        Organizations(h, {
          messages: messages?.organizations,
          summaryMessages: messages?.summary,
          switcher: {
            messages: messages?.switcher,
            model: { busy, activeOrganizationId: undefined, memberships: [] },
            actions: { select: () => Message.Other(), manage: () => Message.Other() },
          },
          verification: verified
            ? undefined
            : {
                messages: messages?.verification,
                model: { busy, email: invitation.email, awaitingCode: model.awaitingCode },
                actions: {
                  request: Message.Request(),
                  complete: Message.Complete(),
                  cancel: Message.Cancel(),
                },
              },
          inbox: {
            messages: messages?.inbox,
            locale,
            model: { busy, verified, invitations },
            actions: {
              reject: (id) => Message.Reject({ id }),
              refresh: Message.Refresh(),
              accept: (id) => Message.Accept({ id }),
            },
          },
          management: manage
            ? {
                target: { organizationId: "org-2", name: "South" },
                members: {
                  messages: messages?.members,
                  model: { busy, members: [] },
                  actions: {
                    editRoles: () => Message.Other(),
                    request: () => Message.Other(),
                    cancel: Message.Other(),
                    confirm: Message.Other(),
                  },
                },
                invitations: {
                  messages: messages?.invitations,
                  locale,
                  model: { ...model, busy, availableRoles: ["admin", "billing"], invitations },
                  actions: {
                    email: (value) => Message.Email({ value }),
                    toggle: (role, checked) => Message.Toggle({ role, checked }),
                    invite: Message.Invite(),
                    resend: (id) => Message.Resend({ id }),
                    revoke: (id) => Message.Revoke({ id }),
                  },
                },
              }
            : undefined,
        }),
        h.p(model.notice),
      ),
  })
}
const button = (name: string) => HtmlLocator.role("button", { name })
const email = HtmlLocator.label("Invite by email")
const code = HtmlLocator.label("Verification code")

it.effect("sends with zero or multiple explicit roles and revokes by invitation ID", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(host(), {})
    const form = HtmlLocator.role("form", { name: "Invite a member" })
    scene
      .expect(button("Send invitation"))
      .toBeDisabled()
      .expect(HtmlLocator.label("Owner"))
      .toBeAbsent()
      .type(email, "new@example.test")
      .submit(form)
      .expect(Locator.text("Invite new@example.test ()"))
      .toExist()
      .click(HtmlLocator.label("admin"))
      .click(HtmlLocator.label("billing"))
      .submit(form)
      .expect(Locator.text("Invite new@example.test (admin, billing)"))
      .toExist()
      .click(HtmlLocator.label("admin"))
      .submit(form)
      .expect(Locator.text("Invite new@example.test (billing)"))
      .toExist()
      .expect(Locator.text(invitation.email))
      .toExist()
      .click(button("Revoke invitation"))
      .expect(Locator.text("Revoke invite-1"))
      .toExist()
  }),
)

it.effect("refreshes and accepts by invitation ID without changing the current account", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(host({ manage: false }), {})
    scene
      .expect(email)
      .toBeAbsent()
      .expect(Locator.text("Studio"))
      .toExist()
      .click(button("Refresh invitations"))
      .expect(Locator.text("Refresh"))
      .toExist()
      .click(button("Accept invitation"))
      .expect(Locator.text("Accept invite-1"))
      .toExist()
      .expect(button("Personal account"))
      .toHaveAttribute("aria-current", "true")
  }),
)

it.effect(
  "gates received invitations and verifies the account address with an uncontrolled code",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(host({ verified: false, manage: false }), {})
      scene
        .expect(Locator.text("Studio"))
        .toBeAbsent()
        .expect(button("Accept invitation"))
        .toBeAbsent()
        .expect(button("Reject invitation"))
        .toBeAbsent()
        .expect(Locator.text(invitation.email))
        .toExist()
        .expect(code)
        .toBeAbsent()
        .click(button("Send verification code"))
        .expect(code)
        .toHaveAttribute("id", "eau-verification-code")
        .expect(code)
        .toHaveAttribute("autocomplete", "one-time-code")
        .click(button("Cancel"))
        .expect(code)
        .toBeAbsent()
        .click(button("Send verification code"))
        .submit(HtmlLocator.role("form", { name: "Verify email" }))
        .expect(Locator.text("Complete"))
        .toExist()
    }),
)

it.effect("disables invitation and verification actions during requests", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(host({ busy: true }), {})
    for (const control of [
      email,
      HtmlLocator.label("admin"),
      button("Send invitation"),
      button("Revoke invitation"),
      button("Reject invitation"),
      button("Resend invitation"),
      button("Refresh invitations"),
      button("Accept invitation"),
    ])
      scene.expect(control).toBeDisabled()
    const pending = yield* HtmlScene.make(host({ busy: true, verified: false }), {})
    pending.expect(button("Send verification code")).toBeDisabled()
  }),
)

it.effect("distinguishes empty sent and received invitations", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(host({ empty: true }), {})
    scene
      .expect(Locator.text("No pending invitations."))
      .toExist()
      .expect(Locator.text("No invitations for your account."))
      .toExist()
      .expect(button("Accept invitation"))
      .toBeAbsent()
      .expect(button("Revoke invitation"))
      .toBeAbsent()
  }),
)

const expiry = (locale: string) =>
  new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).format(invitation.expiresAt)

it.effect("formats invitation dates with the explicit locale and English fallback", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      host({ manage: false }, { locale: "es-MX", messages: organizationEs }),
      {},
    )
    scene
      .expect(Locator.text("Vence el " + expiry("es-MX")))
      .toExist()
      .expect(Locator.text("Roles: billing"))
      .toExist()
      .click(button("Aceptar invitación"))
      .expect(Locator.text("Accept invite-1"))
      .toExist()
    const other = yield* HtmlScene.make(host(), {})
    other.expect(Locator.text("Expires " + expiry("en"))).toExist()
  }),
)

it.effect("localizes management and verification while keeping the code uncontrolled", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      host({ verified: false }, { locale: "es", messages: organizationEs }),
      {},
    )
    scene
      .expect(Locator.text("South · Sin identificador URL · ID: org-2"))
      .toExist()
      .expect(Locator.text("Vence el " + expiry("es")))
      .toExist()
      .expect(button("Revocar invitación"))
      .toExist()
      .click(button("Enviar código de verificación"))
      .expect(HtmlLocator.label("Código de verificación"))
      .toHaveAttribute("autocomplete", "one-time-code")
      .submit(HtmlLocator.role("form", { name: "Verificar correo electrónico" }))
      .expect(Locator.text("Complete"))
      .toExist()
  }),
)

it.effect("dispatches resend and recipient rejection separately with the row ID", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(host(), {})
    scene
      .click(button("Resend invitation"))
      .expect(Locator.text("Resend invite-1"))
      .toExist()
      .click(button("Reject invitation"))
      .expect(Locator.text("Reject invite-1"))
      .toExist()
  }),
)

const target = { organizationId: invitation.organizationId, name: invitation.organizationName }
const pendingRows = Array.from({ length: 11 }, (_, i) => ({
  ...invitation,
  invitationId: String(i),
  email: i + "@example.test",
  status: "pending" as const,
}))
const sent = [
  ...pendingRows,
  { ...invitation, status: "expired" as const },
  {
    ...invitation,
    invitationId: "other",
    email: "other@example.test",
    roles: ["billing-admin"],
    status: "expired" as const,
  },
]
const data = {
  ...empty,
  inbox: { verified: true, invitations: [invitation] },
  management: {
    target,
    email: "",
    selectedRoles: [],
    availableRoles: [],
    members: [],
    invitations: sent,
    history: true,
  },
}

it.effect("places one localized Cancel before Send and discards the People draft", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      createOrganizationsPanel({
        locale: "es",
        messages: organizationEs,
        workspace: { section: "people", key: target.organizationId, onReady: () => {} },
      }),
      {},
    )
    const trigger = button("Invitar a un miembro")
    const form = HtmlLocator.role("form", { name: "Invitar a un miembro" })
    const cancel = button("Cancelar")
    const send = button("Enviar invitación")
    scene
      .resolve(Load, Full.Done({ data }))
      .expect(form)
      .toBeAbsent()
      .click(trigger)
      .resolve(HtmlCommand.Focus, { found: true })
    const footer = Locator.get(scene.get(form), Locator.tag("footer"))
    const address = HtmlLocator.label("Invitar por correo electrónico")
    expect(
      Locator.elements(footer)
        .filter((node) => node.tag === "button")
        .map((node) => Locator.textOf(node)),
    ).toEqual(["Cancelar", "Enviar invitación"])
    scene
      .expect(cancel)
      .toHaveAttribute("type", "button")
      .type(address, invitation.email)
      .click(cancel)
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(form)
      .toBeAbsent()
      .click(trigger)
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(send)
      .toBeDisabled()
      .type(address, invitation.email)
      .submit(form)
      .expect(cancel)
      .toBeDisabled()
      .expect(send)
      .toBeDisabled()
      .resolve(Load, Full.Done({ data }))
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(form)
      .toBeAbsent()
  }),
)

it.effect(
  "pages pending invitations and resets to exact role and status matches across history",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(createOrganizationsPanel(), {})
      scene.resolve(Load, Full.Done({ data }))
      const panel = scene.get(Locator.className("org-invitations"))
      const footer = Locator.get(panel, Locator.tag("footer"))
      expect(
        Locator.elements(panel)
          .filter((node) => node.tag === "ul" || node.tag === "footer")
          .map((node) => node.tag),
      ).toEqual(["ul", "footer"])
      expect(Locator.textOf(footer)).toBe("1–10 of 11PreviousNext")
      scene
        .expect(Locator.text("1–10 of 11"))
        .toExist()
        .expect(Locator.text(invitation.email))
        .toBeAbsent()
        .click(button("Next"))
        .expect(Locator.text("11–11 of 11"))
        .toExist()
        .click(button("Previous"))
        .expect(Locator.text("0@example.test"))
        .toExist()
        .click(button("Next"))
      scene
        .change(HtmlLocator.label("Filter by status"), "expired")
        .change(HtmlLocator.label("Filter by role"), "billing")
      scene
        .expect(Locator.text("1–1 of 1"))
        .toExist()
        .expect(Locator.text(invitation.email))
        .toExist()
        .expect(Locator.text("other@example.test"))
        .toBeAbsent()
        .expect(button("Resend invitation"))
        .toBeAbsent()
        .expect(button("Revoke invitation"))
        .toBeAbsent()
        .click(button("Clear filters"))
        .expect(Locator.text("1–10 of 11"))
        .toExist()
    }),
)

it.effect("localizes standalone actions and clamps the last page after revocation", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      createOrganizationInvitationsPanel({ messages: organizationEs, locale: "es" }),
      { target, busy: false, availableRoles: [] },
    )
    scene
      .resolve(Request, Standalone.Done({ data }))
      .expect(button("Rechazar invitación"))
      .toExist()
      .click(button("Siguiente"))
      .expect(button("Reenviar invitación"))
      .toExist()
      .click(button("Revocar invitación"))
      .expect(button("Rechazar invitación"))
      .toBeDisabled()
      .emitted(Events.Pending({ busy: true }))
      .resolve(
        Request,
        Standalone.Done({
          data: {
            ...data,
            invitationFilters: { page: 2, search: "", role: "", sort: "" },
            management: { ...data.management, invitations: pendingRows.slice(0, 10) },
          },
        }),
      )
      .emitted(Events.Pending({ busy: false }))
      .expect(Locator.text("1–10 de 10"))
      .toExist()
  }),
)

it("falls back to pending only for a missing history route", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ invitations: [invitation] }))
    .mockResolvedValueOnce(Response.json({ invitations: sent }))
  vi.stubGlobal("fetch", fetch)
  try {
    const load = () => Effect.runPromise(client.history(target.organizationId))
    await expect(load()).rejects.toBeDefined()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await load()).toEqual({ history: false, invitations: [invitation] })
    expect(await load()).toEqual({ history: true, invitations: sent })
    expect(fetch.mock.calls.map(([url]) => url.split("/").pop())).toEqual([
      "invitationHistory",
      "invitationHistory",
      "invitations",
      "invitationHistory",
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})

it("resends pending rows once, rejects only verified inbox rows and retains revoked history", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ notification: "unknown" }))
    .mockImplementation(() => Promise.resolve(Response.json({ ok: true })))
  vi.stubGlobal("fetch", fetch)
  vi.stubGlobal("window", { confirm: () => true })
  try {
    const { management, inbox } = data
    const copy = client.invitationCopy
    await Effect.runPromise(client.resend(management, invitation.invitationId, copy))
    await Effect.runPromise(
      client.reject({ ...inbox, verified: false }, invitation.invitationId, copy),
    )
    expect(fetch).not.toHaveBeenCalled()
    const notice = await Effect.runPromise(client.resend(management, "0", copy))
    expect(notice?.notice).toBe("Email delivery is uncertain.")
    const rejected = await Effect.runPromise(client.reject(inbox, invitation.invitationId, copy))
    expect(rejected?.inbox.invitations).toEqual([])
    const revoked = await Effect.runPromise(client.revoke(management, "0", copy))
    expect(revoked?.management.invitations[0]?.status).toBe("revoked")
    expect(
      fetch.mock.calls.map(([url, init]) => [url.split("/").pop(), JSON.parse(init.body)]),
    ).toEqual([
      ["resendInvitation", { organizationId: "org-1", invitationId: "0" }],
      ["rejectInvitation", { invitationId: "invite-1" }],
      ["revokeInvitation", { organizationId: "org-1", invitationId: "0" }],
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})
