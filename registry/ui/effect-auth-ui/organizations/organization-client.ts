import { RoleCatalog, RoleImpact } from "@effect-auth-ui/organizations"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { invitationRequests } from "./organization-invitation-page.ts"
import { proposal, selectRole } from "./organization-policy.ts"
import { makeVerification, verificationClient } from "./organization-verification.ts"
import {
  Directory,
  Inbox,
  List,
  Load,
  Members,
  Message,
  Organization,
  type OrganizationsOptions,
  Roles,
  empty,
  english,
} from "./organization-state.ts"

const post = <A>(name: string, body: unknown, schema: Schema.Decoder<A>) =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch("/auth/organizations/" + name, {
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        signal,
        headers: { "content-type": "application/json", "x-effect-auth-csrf": "1" },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw response.status
      const value: unknown = await response.json()
      return value
    },
    catch: (error) => (typeof error === "number" ? error : 0),
  }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(schema)))
const ok = Schema.Struct({ ok: Schema.Literal(true) })
const { history, reject, resend, revoke, send } = invitationRequests(post, ok)
const inbox = () => post("inbox", {}, Inbox)
const loadManagement = (target: typeof Organization.Type, roleEditor: boolean) =>
  Effect.gen(function* () {
    const body = { organizationId: target.organizationId }
    const { members } = yield* post("members", body, Members)
    const { roles } = yield* post("roles", body, Schema.Struct({ roles: Roles }))
    const sent = yield* history(target.organizationId)
    const catalog = roleEditor
      ? yield* post("roleCatalog", body, RoleCatalog).pipe(
          Effect.catchIf(
            (error) => error === 403 || error === 404,
            () => Effect.undefined,
          ),
        )
      : undefined
    return {
      target,
      members,
      availableRoles: roles,
      ...sent,
      email: "",
      selectedRoles: [],
      ...(catalog ? { policy: selectRole(catalog) } : {}),
    }
  })
export function createOrganizationRequests({
  api,
  messages,
  locale = "en",
  globalSearch = false,
  roleEditor = false,
  onNotice,
  onMemberships,
  onManage,
  workspace,
}: OrganizationsOptions = {}) {
  const copy = { ...english, ...messages?.host }
  // Only completed actions can replace an inline status. Keep conflicts, failed
  // reloads and recovery guidance visible after the notification times out.
  const completed = (message: string) => {
    if (!onNotice) return message
    onNotice(message)
    return ""
  }
  const list = () =>
    Effect.gen(function* () {
      const memberships = yield* post("list", {}, List)
      onMemberships?.(memberships)
      return workspace ? memberships : { ...memberships, inbox: yield* inbox() }
    })
  const client = verificationClient(api)
  const manage = (target: typeof Organization.Type) =>
    loadManagement(target, roleEditor).pipe(
      Effect.tap((management) =>
        Effect.sync(() => workspace?.onReady(target, !!management.policy)),
      ),
    )
  const resolve = (memberships: typeof List.Type, key: string) =>
    Effect.gen(function* () {
      const bySlug = key.startsWith("@")
      const match = memberships.organizations.find((organization) =>
        bySlug ? organization.slug === key.slice(1) : organization.organizationId === key,
      )
      if (match || bySlug || !globalSearch || !key) return match
      const { organizations } = yield* post("search", { query: key }, Directory)
      return organizations.find((organization) => organization.organizationId === key)
    })
  return Load.toLayer(
    Effect.gen(function* () {
      const verification = yield* makeVerification(client)
      return ({ data, action }) =>
        Effect.gen(function* () {
          const email = yield* verification.session
          const reset = { ...empty, email, awaitingCode: data.awaitingCode }
          if (action === "list") {
            const memberships = yield* list()
            const initial = { ...reset, ...memberships }
            if (!workspace) return initial
            const target = yield* resolve(memberships, workspace.key)
            if (!target) return { ...initial, notice: copy.denied }
            return { ...initial, management: yield* manage(target) }
          }
          if (action === "refresh")
            return { ...data, inbox: yield* inbox(), notice: copy.refreshed }
          if (action === "cancel") {
            verification.cancel()
            return { ...data, awaitingCode: false, notice: copy.canceled }
          }
          if (action === "request") {
            const requested = yield* verification.request(email, locale).pipe(Effect.isSuccess)
            return {
              ...data,
              awaitingCode: requested,
              notice: requested ? copy.requested : copy.requestFailed,
            }
          }
          if (action === "complete") {
            if (!(yield* verification.complete))
              return {
                ...data,
                notice: copy.verificationFailed,
              }
            const updated = yield* inbox().pipe(
              Effect.catchIf(
                (error) => error !== 401,
                () => Effect.undefined,
              ),
            )
            return {
              ...data,
              awaitingCode: false,
              ...(updated ? { inbox: updated } : {}),
              notice: updated ? copy.verified : copy.verifiedReload,
            }
          }
          if (action === "invite") {
            if (!data.management) return data
            const sent = yield* send(data.management, copy)
            return { ...data, ...sent, notice: completed(sent.notice) }
          }
          if (action === "search") {
            if (!globalSearch) return data
            const { organizations } = yield* post("search", { query: data.query }, Directory)
            return { ...data, results: organizations, notice: copy.matches }
          }
          if (action === "create") {
            const slug = data.slug.trim()
            yield* post("create", { name: data.name, ...(slug ? { slug } : {}) }, Organization)
            return { ...reset, ...(yield* list()), notice: completed(copy.created) }
          }
          if ("select" in action) {
            yield* post("select", { organizationId: action.select }, ok)
            return { ...reset, ...(yield* list()), notice: completed(copy.selected) }
          }
          if ("reject" in action) {
            const change = yield* reject(data.inbox, action.reject, copy)
            return change ? { ...data, ...change, notice: completed(change.notice) } : data
          }
          if ("accept" in action) {
            yield* post("acceptInvitation", { invitationId: action.accept }, ok)
            return {
              ...reset,
              ...(yield* list()),
              notice: completed(copy.joined),
            }
          }
          if ("manage" in action) {
            if (workspace) return data
            if (onManage) {
              onManage(action.manage)
              return data
            }
            return { ...data, management: yield* manage(action.manage), notice: "" }
          }
          if (!data.management) return data
          const { target } = data.management
          if ("policy" in action) {
            const { policy } = data.management
            if (!roleEditor || !policy) return data
            const review = policy.review
            const kind = action.policy === "confirm" ? review?.kind : action.policy
            if (!kind || (review && action.policy !== "confirm")) return data
            const change = proposal(policy, kind)
            if (!change) return data
            const body = {
              organizationId: target.organizationId,
              revision: policy.catalog.revision,
              change,
            }
            const result = yield* Effect.gen(function* () {
              if (review)
                return yield* post(
                  "applyRole",
                  { ...body, confirmation: review.impact.confirmation },
                  ok,
                )
              return yield* post("previewRole", body, RoleImpact)
            }).pipe(
              Effect.catchIf(
                (error) => error === 409,
                () => Effect.undefined,
              ),
            )
            if (result && "confirmation" in result)
              return {
                ...data,
                notice: "",
                management: {
                  ...data.management,
                  policy: { ...policy, review: { kind, impact: result } },
                },
              }
            const { management: previous, ...rest } = data
            const management = yield* manage(previous.target).pipe(
              Effect.catchIf(
                (error) => error !== 401,
                () => Effect.undefined,
              ),
            )
            if (!management) return { ...rest, notice: result ? copy.savedReload : copy.failed }
            const conflict = kind === "delete" ? copy.deleteBlocked : copy.policyChanged
            return { ...rest, management, notice: result ? completed(copy.saved) : conflict }
          }
          if ("revoke" in action) {
            const change = yield* revoke(data.management, action.revoke, copy)
            return change ? { ...data, ...change, notice: completed(change.notice) } : data
          }
          if ("resend" in action) {
            const change = yield* resend(data.management, action.resend, copy)
            return change ? { ...data, ...change, notice: completed(change.notice) } : data
          }
          const subject = { organizationId: target.organizationId, subjectId: action.subjectId }
          if ("roles" in action) yield* post("changeRoles", { ...subject, roles: action.roles }, ok)
          else if (action.kind === "remove") yield* post("remove", subject, ok)
          else yield* post("setOwner", { ...subject, isOwner: action.kind === "grantOwner" }, ok)
          const refreshed = yield* list()
          const management = yield* manage(target).pipe(Effect.orElseSucceed(() => undefined))
          return {
            ...reset,
            ...refreshed,
            ...(management ? { management } : {}),
            notice: management ? completed(copy.saved) : copy.savedReload,
          }
        }).pipe(
          Effect.catch((error) => {
            if (error === 401) {
              verification.cancel()
              return Effect.succeed({
                ...empty,
                notice: copy.signIn,
              })
            }
            if (error === 409 && action === "invite")
              return Effect.succeed({
                ...data,
                notice: copy.existing,
              })
            if (
              typeof action === "object" &&
              ("accept" in action ||
                "reject" in action ||
                "revoke" in action ||
                "resend" in action) &&
              (error === 404 || error === 409)
            )
              return Effect.succeed({
                ...data,
                notice: copy.unavailable,
              })
            if (error === 409)
              return Effect.succeed({
                ...data,
                notice: action === "create" ? copy.limit : copy.owner,
              })
            if (error === 400) return Effect.succeed({ ...data, notice: copy.invalid })
            const notice = error === 403 ? copy.denied : copy.failed
            return Effect.succeed({
              ...empty,
              email: data.email,
              awaitingCode: data.awaitingCode,
              ...(data.inbox ? { inbox: data.inbox } : {}),
              organizations: data.organizations,
              current: data.current,
              notice,
            })
          }),
          Effect.map((data) => Message.Done({ data })),
        )
    }),
  ).pipe(Layer.provide(client.layerFetch))
}
