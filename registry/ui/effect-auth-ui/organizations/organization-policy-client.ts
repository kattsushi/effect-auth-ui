import { RoleCatalog, RoleImpact } from "@effect-auth-ui/organizations"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { ok, post } from "./organization-membership-client.ts"
import { Operation, type Policy, proposal, selectRole } from "./organization-policy.ts"

export const policyCopy = {
  policyChanged: "Nothing saved. Roles or their usage changed. Review the refreshed details.",
  deleteBlocked:
    "Role not deleted. Check for changes, member assignments, active invitations or roles that inherit it.",
}

export const PolicyAction = Schema.Union([Operation, Schema.Literal("confirm")])
export const policyMessages = {
  SelectRole: { id: Schema.UndefinedOr(Schema.String) },
  RoleId: { value: Schema.String },
  RoleToggle: {
    field: Schema.Literals(["actions", "inherits"]),
    id: Schema.String,
    checked: Schema.Boolean,
  },
  CancelReview: {},
}
const Edit = UiSchema.TaggedEnum(policyMessages)

export function editPolicy(policy: typeof Policy.Type, msg: typeof Edit.Type) {
  if (policy.review) {
    const { catalog, selectedId, draft } = policy
    return msg._tag === "CancelReview" ? { catalog, selectedId, draft } : policy
  }
  if (msg._tag === "SelectRole") return selectRole(policy.catalog, msg.id)
  if (msg._tag === "RoleId" && policy.selectedId === undefined)
    return { ...policy, draft: { ...policy.draft, id: msg.value } }
  if (msg._tag === "RoleToggle") {
    const ids = policy.draft[msg.field]
    const values = msg.checked
      ? Array.union(ids, [msg.id])
      : Array.filter(ids, (id) => id !== msg.id)
    return { ...policy, draft: { ...policy.draft, [msg.field]: values } }
  }
  return policy
}

export const loadPolicy = (organizationId: string) =>
  post("roleCatalog", { organizationId }, RoleCatalog).pipe(
    Effect.map((catalog) => selectRole(catalog)),
    Effect.catchIf(
      (error) => error === 403 || error === 404,
      () => Effect.undefined,
    ),
  )

export const changePolicy = (
  organizationId: string,
  policy: typeof Policy.Type,
  action: typeof PolicyAction.Type,
  copy: typeof policyCopy & { readonly saved: string },
) =>
  Effect.gen(function* () {
    const review = policy.review
    const kind = action === "confirm" ? review?.kind : action
    if (!kind || (review && action !== "confirm")) return undefined
    const change = proposal(policy, kind)
    if (!change) return undefined
    const body = {
      organizationId,
      revision: policy.catalog.revision,
      change,
    }
    const result = yield* Effect.gen(function* () {
      if (review)
        return yield* post("applyRole", { ...body, confirmation: review.impact.confirmation }, ok)
      return yield* post("previewRole", body, RoleImpact)
    }).pipe(
      Effect.catchIf(
        (error) => error === 409,
        () => Effect.undefined,
      ),
    )
    if (result && "confirmation" in result) return { review: { kind, impact: result } }
    const conflict = kind === "delete" ? copy.deleteBlocked : copy.policyChanged
    return { saved: !!result, notice: result ? copy.saved : conflict }
  })
