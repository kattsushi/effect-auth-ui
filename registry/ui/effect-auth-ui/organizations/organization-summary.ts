export interface OrganizationSummary {
  readonly organizationId: string
  readonly name: string
  readonly slug?: string
}

const english = {
  noSlug: "No slug",
  label: (name: string, slug: string, id: string) => `${name} · ${slug} · ID: ${id}`,
}

export type OrganizationSummaryMessages = Readonly<Partial<typeof english>>

export function organizationLabel(
  { name, slug, organizationId }: OrganizationSummary,
  messages?: OrganizationSummaryMessages,
) {
  const copy = { ...english, ...messages }
  return copy.label(name, slug ?? copy.noSlug, organizationId)
}
