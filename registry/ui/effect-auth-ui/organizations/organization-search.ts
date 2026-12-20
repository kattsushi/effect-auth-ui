import type * as Html from "effect/ui/html/Html"
import { organizationButtons } from "./organization-buttons.ts"
import {
  organizationLabel,
  type OrganizationSummary,
  type OrganizationSummaryMessages,
} from "./organization-summary.ts"
import { organizationInput } from "./organization-input.ts"

const english = {
  title: "Manage organizations",
  form: "Organization search",
  query: "Search by name or ID",
  search: "Search",
  loading: "Loading…",
  empty: "No matches. Try another name or ID.",
  manage: (label: string) => "Manage " + label,
}

export interface OrganizationSearchProps<Msg> {
  readonly messages?: Readonly<Partial<typeof english>> | undefined
  readonly summaryMessages?: OrganizationSummaryMessages | undefined

  readonly model: {
    readonly busy: boolean
    readonly query: string
    readonly results: ReadonlyArray<OrganizationSummary> | undefined
  }
  readonly actions: {
    readonly query: (value: string) => Msg
    readonly search: Msg
    readonly manage: (organizationId: string) => Msg
  }
}

export function OrganizationSearch<Msg>(
  h: Html.H<Msg>,
  { model, actions, messages, summaryMessages }: OrganizationSearchProps<Msg>,
) {
  const copy = { ...english, ...messages }
  const { primary, secondary } = organizationButtons(h)
  return h.section.class("org-search").children(
    h.h2(copy.title),
    h.form
      .attr("aria-label", copy.form)
      .on("submit", actions.search)
      .children(
        h.label(
          copy.query,
          organizationInput(h)
            .attr("type", "search")
            .value(model.query)
            .disabled(model.busy)
            .on("input", ({ value }) => actions.query(value)),
        ),
        primary.attr("type", "submit").disabled(model.busy).children(copy.search),
      ),
    model.busy && h.p.attr("role", "status").children(copy.loading),
    model.results &&
      (model.results.length === 0
        ? !model.busy && h.p.attr("role", "status").children(copy.empty)
        : h.ul.class("org-results").children(
            ...model.results.map((org) =>
              h.li.key(org.organizationId).children(
                secondary
                  .attr("type", "button")
                  .disabled(model.busy)
                  .on("click", actions.manage(org.organizationId))
                  .children(copy.manage(organizationLabel(org, summaryMessages))),
              ),
            ),
          )),
  )
}
