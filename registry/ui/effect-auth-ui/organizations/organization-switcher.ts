import type * as Html from "effect/ui/html/Html"
import { organizationButtons } from "./organization-buttons.ts"
import {
  organizationLabel,
  type OrganizationSummary,
  type OrganizationSummaryMessages,
} from "./organization-summary.ts"

const english = {
  title: "Current account",
  personal: "Personal account",
  current: "Current",
  loading: "Loading memberships…",
  empty: "No organization memberships.",
  selectAction: "Select",
  select: (label: string) => "Select " + label,
  manageLabel: (label: string) => "Manage " + label,
  manage: "Manage",
}

export interface OrganizationSwitcherProps<Msg> {
  readonly compact?: boolean | undefined
  readonly messages?: Readonly<Partial<typeof english>> | undefined
  readonly summaryMessages?: OrganizationSummaryMessages | undefined

  readonly model: {
    readonly busy: boolean
    readonly activeOrganizationId: string | undefined
    readonly memberships: ReadonlyArray<OrganizationSummary>
  }
  readonly actions: {
    readonly select: (organizationId: string | undefined) => Msg
    readonly manage: (organizationId: string) => Msg
  }
}

export function OrganizationSwitcher<Msg>(
  h: Html.H<Msg>,
  { model, actions, messages, summaryMessages, compact }: OrganizationSwitcherProps<Msg>,
) {
  const copy = { ...english, ...messages }
  const { primary, secondary } = organizationButtons(h)
  const select = (id: string | undefined, label: string, visible = label) => {
    const current = model.activeOrganizationId === id
    return (compact ? secondary : primary)
      .attrs({ type: "button", "aria-current": current ? "true" : "false", "aria-label": label })
      .disabled(model.busy || current)
      .on("click", actions.select(id))
      .children(visible)
  }
  return h.section.class("org-switcher").children(
    h.h2(copy.title),
    select(undefined, copy.personal),
    model.activeOrganizationId === undefined && h.span.class("org-current").children(copy.current),
    model.memberships.length === 0
      ? h.p.attr("role", "status").children(model.busy ? copy.loading : copy.empty)
      : h.ul.class("org-memberships").children(
          ...model.memberships.map((org) => {
            const ambiguous =
              compact &&
              !org.slug &&
              model.memberships.some(
                (other) =>
                  other.organizationId !== org.organizationId &&
                  !other.slug &&
                  other.name === org.name,
              )
            const fallback = ambiguous ? org.organizationId : undefined
            const detail = org.slug ? "@" + org.slug : fallback
            const label = compact
              ? [org.name, detail].filter(Boolean).join(" · ")
              : organizationLabel(org, summaryMessages)
            return h.li.key(org.organizationId).children(
              compact &&
                h.div.class("org-identity").children(h.h3(org.name), detail && h.p(detail)),
              select(
                org.organizationId,
                copy.select(label),
                compact ? copy.selectAction : undefined,
              ),
              model.activeOrganizationId === org.organizationId &&
                h.span.class("org-current").children(copy.current),
              secondary
                .attrs({ type: "button", "aria-label": copy.manageLabel(label) })
                .disabled(model.busy)
                .on("click", actions.manage(org.organizationId))
                .children(copy.manage),
            )
          }),
        ),
  )
}
