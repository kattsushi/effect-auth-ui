import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as Component from "effect/ui/Component"
import * as UiSchema from "effect/ui/UiSchema"
import * as Html from "effect/ui/html/Html"
import {
  Events,
  type MembershipOptions,
  Scope,
  membershipCopy,
  mountOrganizationMembership,
} from "./organization-membership.ts"
import { Policy } from "./organization-policy.ts"
import {
  PolicyAction,
  changePolicy,
  editPolicy,
  loadPolicy,
  policyCopy,
  policyMessages,
} from "./organization-policy-client.ts"
import {
  OrganizationRoleEditor,
  type OrganizationRoleEditorProps,
} from "./organization-role-editor.ts"

const Model = Schema.Struct({
  busy: Schema.Boolean,
  policy: Schema.optionalKey(Policy),
  notice: Schema.String,
})
export const Message = UiSchema.TaggedEnum({
  ...policyMessages,
  Run: { action: PolicyAction },
  Done: { policy: Schema.optionalKey(Policy) },
  Refresh: { notice: Schema.String },
  Failed: { expired: Schema.Boolean, notice: Schema.String },
})
export class Request extends Command.Service<Request>()("@effect-auth-ui/organizations/Policy", {
  args: {
    organizationId: Schema.String,
    change: Schema.optionalKey(Schema.Struct({ action: PolicyAction, policy: Policy })),
  },
  success: Message,
}) {}

export type OrganizationRoleEditorOptions = MembershipOptions<
  {
    readonly roleEditor?: OrganizationRoleEditorProps<never>["messages"]
  },
  typeof policyCopy
>

export function createOrganizationRoleEditorPanel({
  locale = "en",
  messages,
}: OrganizationRoleEditorOptions = {}) {
  const copy = { ...membershipCopy, ...policyCopy, ...messages?.host }
  const requests = Request.toLayer(({ organizationId, change }) =>
    Effect.gen(function* () {
      if (!change) {
        const policy = yield* loadPolicy(organizationId)
        return Message.Done(policy ? { policy } : {})
      }
      const { policy, action } = change
      const result = yield* changePolicy(organizationId, policy, action, copy)
      if (!result) return Message.Done({ policy })
      if ("review" in result) return Message.Done({ policy: { ...policy, review: result.review } })
      return Message.Refresh({ notice: result.notice })
    }).pipe(
      Effect.catch((error) =>
        Effect.succeed(
          Message.Failed({
            expired: error === 401,
            notice: error === 403 ? copy.denied : copy.failed,
          }),
        ),
      ),
    ),
  )

  const Panel = Html.component({
    name: "OrganizationRoleEditor",
    props: Scope,
    events: Events,
    model: Model,
    message: Message,
  }).make({
    init: ($) => {
      const target = $.props.target
      return target
        ? $.set({ busy: true, notice: "" }).run(
            Request.make({ organizationId: target.organizationId }),
          )
        : { busy: false, notice: "" }
    },
    update: ($, msg) => {
      const { busy, policy } = $.model
      const target = $.props.target
      if (msg._tag === "Done") {
        const done = { busy: false, notice: "", ...(msg.policy ? { policy: msg.policy } : {}) }
        return policy ? $.set(done).emit(Events.Pending({ busy: false })) : done
      }
      if (msg._tag === "Failed") {
        if (msg.expired) return $.set({ busy: false, notice: "" }).emit(Events.Expired())
        return policy
          ? $.set({ ...$.model, busy: false, notice: msg.notice }).emit(
              Events.Pending({ busy: false }),
            )
          : { busy: false, notice: msg.notice }
      }
      if (msg._tag === "Refresh")
        return $.emit(Events.Refresh({ keepTarget: true, notice: msg.notice }))
      if (busy || $.props.busy || !policy || !target) return $.model
      if (msg._tag === "Run")
        return $.set({ ...$.model, busy: true })
          .emit(Events.Pending({ busy: true }))
          .run(
            Request.make({
              organizationId: target.organizationId,
              change: { policy, action: msg.action },
            }),
          )
      return { policy: editPolicy(policy, msg), busy: false, notice: "" }
    },
    view: (h, { busy, notice, policy }) =>
      h.div.attr("lang", locale).children(
        h.p.attr("role", "status").children(busy ? copy.working : notice),
        policy &&
          OrganizationRoleEditor(h, {
            messages: messages?.roleEditor,
            model: { ...policy, busy: busy || h.props.busy },
            actions: {
              select: (id) => Message.SelectRole({ id }),
              id: (value) => Message.RoleId({ value }),
              toggle: (field, id, checked) => Message.RoleToggle({ field, id, checked }),
              preview: (action) => Message.Run({ action }),
              cancel: Message.CancelReview(),
              confirm: Message.Run({ action: "confirm" }),
            },
          }),
      ),
  })

  return Component.provide(Panel, requests)
}

export const OrganizationRoleEditorPanel = createOrganizationRoleEditorPanel()

export function mountOrganizationRoleEditor(options: OrganizationRoleEditorOptions = {}) {
  mountOrganizationMembership({
    ...options,
    roleEditor: createOrganizationRoleEditorPanel(options),
  })
}
