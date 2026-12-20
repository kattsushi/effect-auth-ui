import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Html from "effect/ui/html/Html"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as HtmlScene from "effect/ui/html/testing/HtmlScene"
import * as Locator from "effect/ui/testing/Locator"
import {
  browseMembers,
  memberCopy,
  MemberFilters,
  memberPage,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-member-page.ts"

import { OrganizationMembers } from "../../../../registry/ui/effect-auth-ui/organizations/organization-members.ts"

const members = Array.from({ length: 51 }, (_, index) => ({
  subjectId: `id-${String(index).padStart(2, "0")}`,
  name: `Person ${String(50 - index).padStart(2, "0")}`,
  email: `person${index}@example.test`,
  isOwner: index === 0,
  roles: index % 2 ? ["admin"] : ["member"],
}))
const defaults = { search: "", role: "", sort: "" }

it.effect("navigates by range and toggles columns without losing the current page", () =>
  Effect.gen(function* () {
    const Host = Html.component({
      name: "MemberControls",
      props: Schema.Struct({}),
      model: MemberFilters,
      message: MemberFilters,
    }).make({
      init: () => defaults,
      update: (_, filters) => filters,
      view: (h, filters) => {
        const { toolbar, footer, model } = browseMembers(
          h,
          { members, availableRoles: [] },
          filters,
          "en",
          memberCopy,
          false,
          undefined,
          () => filters,
          (next) => next,
        )
        return OrganizationMembers(h, {
          toolbar,
          footer,
          model: { ...model, busy: false },
          actions: {
            editRoles: () => filters,
            request: () => filters,
            cancel: filters,
            confirm: filters,
          },
        })
      },
    })
    const scene = yield* HtmlScene.make(Host, {})
    const footer = scene.get(Locator.tag("footer"))
    const nodes = Locator.elements(scene.root)
    const rows = scene.get(Locator.className("org-member-list"))
    const columns = scene.get(HtmlLocator.role("group", { name: "Columns" }))
    expect(nodes.indexOf(columns)).toBeLessThan(nodes.indexOf(rows))
    expect(nodes.indexOf(rows)).toBeLessThan(nodes.indexOf(footer))
    expect(Locator.all(columns, Locator.tag("label")).map(Locator.textOf)).toEqual([
      "Email",
      "Roles",
    ])
    expect(Locator.get(footer, HtmlLocator.label("Members per page"))).toBeDefined()
    expect(Locator.textOf(footer)).toMatch(/1–10 of 51.*PreviousNext/)
    const previous = HtmlLocator.role("button", { name: "Previous" })
    const email = HtmlLocator.label("Email")
    scene
      .expect(previous)
      .toBeDisabled()
      .expect(Locator.text("1–10 of 51"))
      .toExist()
      .click(HtmlLocator.role("button", { name: "Next" }))
      .expect(Locator.text("person10@example.test"))
      .toExist()
      .click(email)
      .expect(Locator.text("person10@example.test"))
      .toBeAbsent()
      .expect(Locator.text("11–20 of 51"))
      .toExist()
      .click(email)
      .click(previous)
      .expect(Locator.text("person0@example.test"))
      .toExist()
  }),
)

it("filters and sorts the complete membership before taking a page", () => {
  const filters = { search: " PERSON ", role: "member", sort: "nameAsc" }
  const page = memberPage(members, filters, "en")
  expect(page.total).toBe(26)
  expect(page.visible).toEqual(
    members
      .filter((_, i) => i % 2 === 0)
      .reverse()
      .slice(0, 10),
  )
  for (const search of ["id-50", "Person 00", "PERSON50@EXAMPLE.TEST"]) {
    expect(memberPage(members, { ...defaults, search }, "en").visible).toEqual([members[50]])
  }
  expect(memberPage(members, { ...defaults, sort: "idDesc" }, "en").visible[0]).toEqual(members[50])
})

it("supports all sizes and clamps after the last row is removed", () => {
  for (const size of [10, 20, 50] as const) {
    const rows = members.slice(0, size + 1)
    const filters = { ...defaults, size, page: 2 }
    expect(memberPage(rows, filters, "en").visible).toEqual([members[size]])
    const remaining = rows.slice(0, size)
    const result = memberPage(remaining, filters, "en")
    expect(result.page).toBe(1)
    expect(result.visible).toEqual(remaining)
  }
})
