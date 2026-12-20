import * as MutationHttp from "../account/mutation-http.ts"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Organizations from "@effect-auth-ui/organizations"
import { post, type Operation } from "./http-internal.ts"

export type Operations<R> = {
  readonly roleCatalog: (id: string) => Operation<Organizations.RoleCatalog, R>
  readonly previewRole: (
    id: string,
    change: Organizations.RoleChange,
    revision: string,
  ) => Operation<Organizations.RoleImpact, R>
  readonly applyRole: (
    id: string,
    change: Organizations.RoleChange,
    revision: string,
    confirmation: string,
  ) => Operation<void, R>
}

export type Options<R> = {
  readonly organizations: Operations<R>
}

export const routes = <I, R>(
  http: MutationHttp.ProtectedHttp<I>,
  { organizations }: Options<R>,
) => {
  const org = post(http)
  const organizationId = Organizations.OrganizationId
  const ok = Effect.as({ ok: true })
  const proposal = {
    organizationId,
    change: Organizations.RoleChange,
    revision: Schema.NonEmptyString,
  }
  return HttpRouter.addAll([
    org("roleCatalog", Schema.Struct({ organizationId }), ({ organizationId }) =>
      organizations.roleCatalog(organizationId),
    ),
    org("previewRole", Schema.Struct(proposal), ({ organizationId, change, revision }) =>
      organizations.previewRole(organizationId, change, revision),
    ),
    org(
      "applyRole",
      Schema.Struct({ ...proposal, confirmation: Schema.NonEmptyString }),
      ({ organizationId, change, revision, confirmation }) =>
        organizations.applyRole(organizationId, change, revision, confirmation).pipe(ok),
    ),
  ]).pipe(http.middleware, Layer.provide(MutationHttp.transportErrors))
}
