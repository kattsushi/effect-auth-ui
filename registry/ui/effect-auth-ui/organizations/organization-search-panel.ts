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
import { Directory, Organization, post } from "./organization-membership-client.ts"
import { OrganizationSearch, type OrganizationSearchProps } from "./organization-search.ts"

const Model = Schema.Struct({
  query: Schema.String,
  results: Schema.optionalKey(Schema.Array(Organization)),
  busy: Schema.Boolean,
  notice: Schema.String,
})
export const Message = UiSchema.TaggedEnum({
  Query: { value: Schema.String },
  Search: {},
  Manage: { id: Schema.String },
  Done: Directory.fields,
  Failed: { expired: Schema.Boolean, notice: Schema.String },
})
class Search extends Command.Service<Search>()("@effect-auth-ui/organizations/Search", {
  args: { query: Schema.String },
  success: Message,
}) {}

export type OrganizationSearchOptions = MembershipOptions<
  {
    readonly search?: OrganizationSearchProps<never>["messages"]
  },
  { readonly matches: string }
>

export function createOrganizationSearchPanel({
  locale = "en",
  messages,
}: OrganizationSearchOptions = {}) {
  const copy = { ...membershipCopy, matches: "Showing up to 25 matches.", ...messages?.host }
  const search = Search.toLayer(({ query }) =>
    post("search", { query }, Directory).pipe(
      Effect.map(Message.Done),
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
    name: "OrganizationSearch",
    props: Scope,
    events: Events,
    model: Model,
    message: Message,
  }).make({
    init: () => ({ query: "", busy: false, notice: "" }),
    update: ($, msg) => {
      const { query, results } = $.model
      if (msg._tag === "Done")
        return { query, results: msg.organizations, notice: copy.matches, busy: false }
      if (msg._tag === "Failed")
        return msg.expired
          ? $.set({ query: "", busy: false, notice: "" }).emit(Events.Expired())
          : { query, busy: false, notice: msg.notice }
      if ($.model.busy || $.props.busy) return $.model
      if (msg._tag === "Query") return { ...$.model, query: msg.value }
      if (msg._tag === "Manage") {
        const target = results?.find((org) => org.organizationId === msg.id)
        return target ? $.emit(Events.Manage({ target })) : $.model
      }
      return $.set({ query, busy: true, notice: "" }).run(Search.make({ query }))
    },
    view: (h, model) =>
      h.div.attr("lang", locale).children(
        h.p.attr("role", "status").children(model.notice),
        OrganizationSearch(h, {
          messages: messages?.search,
          summaryMessages: messages?.summary,
          model: { busy: model.busy || h.props.busy, query: model.query, results: model.results },
          actions: {
            query: (value) => Message.Query({ value }),
            search: Message.Search(),
            manage: (id) => Message.Manage({ id }),
          },
        }),
      ),
  })

  return Component.provide(Panel, search)
}

export const OrganizationSearchPanel = createOrganizationSearchPanel()

export function mountOrganizationSearch(options: OrganizationSearchOptions = {}) {
  mountOrganizationMembership({ ...options, search: createOrganizationSearchPanel(options) })
}
