import * as MutationHttp from "../account/mutation-http.ts"
import { SubjectId } from "@yielded/auth/Schema"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Organizations from "@effect-auth-ui/organizations"
import { EmptyBody, post, type Operation } from "./http-internal.ts"

export type Operations<R> = {
  readonly listMine: () => Operation<ReadonlyArray<Organizations.Organization>, R>
  readonly current: () => Operation<Organizations.Organization | null, R>
  readonly create: (input: Organizations.CreateInput) => Operation<Organizations.Organization, R>
  readonly select: (id: string | null) => Operation<void, R>
  readonly listMembers: (id: string) => Operation<ReadonlyArray<Organizations.Membership>, R>
  readonly listRoles: (id: string) => Operation<Organizations.Roles, R>
  readonly changeRoles: (
    id: string,
    target: SubjectId,
    roles: Organizations.Roles,
  ) => Operation<void, R>
  readonly setOwner: (id: string, target: SubjectId, owner: boolean) => Operation<void, R>
  readonly removeMember: (id: string, target: SubjectId) => Operation<void, R>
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
  const member = { organizationId, subjectId: SubjectId }
  const ok = Effect.as({ ok: true })
  return HttpRouter.addAll([
    org("list", EmptyBody, () =>
      Effect.gen(function* () {
        const organizationsForUser = yield* organizations.listMine()
        const current = yield* organizations.current()
        return { organizations: organizationsForUser, current }
      }),
    ),
    org(
      "create",
      Schema.Struct({ name: Schema.String, slug: Schema.optionalKey(Schema.String) }),
      (input) => organizations.create(input),
    ),
    org("select", Schema.Struct({ organizationId: Schema.NullOr(organizationId) }), (body) =>
      organizations.select(body.organizationId).pipe(ok),
    ),
    org("members", Schema.Struct({ organizationId }), (body) =>
      organizations.listMembers(body.organizationId).pipe(Effect.map((members) => ({ members }))),
    ),
    org("roles", Schema.Struct({ organizationId }), ({ organizationId }) =>
      organizations.listRoles(organizationId).pipe(Effect.map((roles) => ({ roles }))),
    ),
    org("changeRoles", Schema.Struct({ ...member, roles: Organizations.Roles }), (body) =>
      organizations.changeRoles(body.organizationId, body.subjectId, body.roles).pipe(ok),
    ),
    org("setOwner", Schema.Struct({ ...member, isOwner: Schema.Boolean }), (body) =>
      organizations.setOwner(body.organizationId, body.subjectId, body.isOwner).pipe(ok),
    ),
    org("remove", Schema.Struct(member), (body) =>
      organizations.removeMember(body.organizationId, body.subjectId).pipe(ok),
    ),
  ]).pipe(http.middleware, Layer.provide(MutationHttp.transportErrors))
}
