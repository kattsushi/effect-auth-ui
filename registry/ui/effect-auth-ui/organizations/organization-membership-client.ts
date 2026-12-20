import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

export const membershipCopy = {
  created: "Organization created.",
  selected: "Current account updated.",
  saved: "Change saved.",
  savedReload: "Change saved. Reopen management to check access.",
  signIn: "Sign in to continue. Reload if your session has changed.",
  limit: "Check your organization limit or choose another slug.",
  owner: "Keep at least one active owner.",
  invalid: "Check the submitted values and try again.",
  denied: "You do not have permission for this action.",
  failed: "Unable to confirm the current state. Refresh to try again.",
  title: "Organizations",
  working: "Working…",
}

export function toggleRole(selected: ReadonlyArray<string>, role: string, checked: boolean) {
  return checked ? [...selected, role] : selected.filter((id) => id !== role)
}

export const Organization = Schema.Struct({
  organizationId: Schema.String,
  name: Schema.String,
  slug: Schema.optionalKey(Schema.String),
})
export const Directory = Schema.Struct({ organizations: Schema.Array(Organization) })
export const List = Schema.Struct({ ...Directory.fields, current: Schema.NullOr(Organization) })
export const Roles = Schema.Array(Schema.String)
export const Member = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  email: Schema.optionalKey(Schema.String),
  avatar: Schema.optionalKey(Schema.String),
  subjectId: Schema.String,
  isOwner: Schema.Boolean,
  roles: Roles,
})
export const Members = Schema.Struct({ members: Schema.Array(Member) })
export const Change = Schema.Struct({
  subjectId: Schema.String,
  kind: Schema.Literals(["grantOwner", "revokeOwner", "remove"]),
})

export const post = <A>(name: string, body: unknown, schema: Schema.Decoder<A>) =>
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
export const ok = Schema.Struct({ ok: Schema.Literal(true) })

export const listMemberships = post("list", {}, List)

export function createOrganization(name: string, slug: string) {
  const trimmed = slug.trim()
  return post("create", { name, ...(trimmed ? { slug: trimmed } : {}) }, Organization)
}

export const selectOrganization = (organizationId: string | null) =>
  post("select", { organizationId }, ok)

export const loadMembership = (target: typeof Organization.Type) =>
  Effect.gen(function* () {
    const body = { organizationId: target.organizationId }
    const { members } = yield* post("members", body, Members)
    const { roles } = yield* post("roles", body, Schema.Struct({ roles: Roles }))
    return { target, members, availableRoles: roles }
  })

export function changeMembership(
  organizationId: string,
  action: typeof Change.Type | { readonly subjectId: string; readonly roles: typeof Roles.Type },
) {
  const subject = { organizationId, subjectId: action.subjectId }
  if ("roles" in action) return post("changeRoles", { ...subject, roles: action.roles }, ok)
  if (action.kind === "remove") return post("remove", subject, ok)
  return post("setOwner", { ...subject, isOwner: action.kind === "grantOwner" }, ok)
}
