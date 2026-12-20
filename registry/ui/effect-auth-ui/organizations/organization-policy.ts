import * as Organizations from "@effect-auth-ui/organizations"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

export const Operation = Schema.Literals(["save", "delete"])
export const Policy = Schema.Struct({
  catalog: Organizations.RoleCatalog,
  selectedId: Schema.UndefinedOr(Schema.String),
  draft: Schema.Struct({
    id: Schema.String,
    actions: Schema.Array(Schema.String),
    inherits: Schema.Array(Schema.String),
  }),
  review: Schema.optionalKey(Schema.Struct({ kind: Operation, impact: Organizations.RoleImpact })),
})

export function selectRole(catalog: Organizations.RoleCatalog, id?: string): typeof Policy.Type {
  const role = Option.getOrUndefined(Array.findFirst(catalog.roles, (item) => item.id === id))
  return {
    catalog,
    selectedId: role?.id,
    draft: role
      ? { id: role.id, actions: role.actions, inherits: role.inherits }
      : { id: "", actions: [], inherits: [] },
  }
}

export function proposal(
  policy: typeof Policy.Type,
  kind: typeof Operation.Type,
): Organizations.RoleChange | undefined {
  const { selectedId, catalog, draft } = policy
  if (selectedId === undefined) {
    if (kind === "delete") return undefined
    return { kind: "create", role: { ...draft, id: String.trim(draft.id) } }
  }
  if (
    draft.id !== selectedId ||
    !Array.some(catalog.roles, (role) => role.id === selectedId && role.editable)
  )
    return undefined
  return kind === "delete" ? { kind, id: selectedId } : { kind: "update", role: draft }
}
