import type { SubjectId } from "@yielded/auth/Schema"
import * as SqlClient from "effect/sql/SqlClient"
import type * as Authorization from "@effect-auth-ui/core/Authorization"
import type * as Organizations from "@effect-auth-ui/organizations"
import * as OrganizationsHttp from "../../../../registry/server/organizations/http.ts"
import * as OrganizationsApi from "@effect-auth-ui/organizations/Operations"
import { organizationPolicy } from "../../../../registry/server/organizations/membership.ts"
import { EmailDelivery } from "@yielded/auth"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as InvitationMail from "../../../../registry/server/organizations/invitation-mail.ts"
import { directory, server, type AuthHttp, type ServerOptions } from "./server.ts"

export const organizationRoutes = (
  http: AuthHttp,
  options: Organizations.Options = {},
  globalAuthorization?: Layer.Layer<Authorization.Service>,
  invitationMail?: InvitationMail.Options,
  roleEditor?: OrganizationServerOptions["roleEditor"],
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const identity = yield* directory
      const delivery = yield* EmailDelivery.EmailDelivery
      const organizations = yield* OrganizationsApi.make({
        ...organizationPolicy,
        memberIdentities: ({ subjectIds }) =>
          sql<{ id: SubjectId; name: string; email: string }>`
          SELECT id, "displayName" AS name, email FROM members WHERE ${sql.in("id", subjectIds)} AND status = 'active'
        `.pipe(
            Effect.map((rows) => new Map(rows.map(({ id, name, email }) => [id, { name, email }]))),
          ),
        ...identity,
        ...(roleEditor ? { roleEditor } : {}),
        options,
        ...(globalAuthorization ? { globalAuthorization } : {}),
      })
      return OrganizationsHttp.routes(http, {
        organizations,
        identity,
        roleEditor: !!roleEditor,
        globalSearch: !!globalAuthorization,
        notify: InvitationMail.notify(delivery, invitationMail),
      })
    }),
  ).pipe(
    Layer.provide(
      Layer.effectDiscard(
        roleEditor
          ? Effect.andThen(OrganizationsApi.initialize, OrganizationsApi.initializeRoleEditor)
          : OrganizationsApi.initialize,
      ),
    ),
  )

export type OrganizationServerOptions = ServerOptions & {
  organizationOptions?: Organizations.Options
  roleEditor?: { readonly actions: ReadonlyArray<string> }
  invitationMail?: InvitationMail.Options
}
export function createOrganizationsHandler(options: OrganizationServerOptions) {
  const { http, serve } = server(options)
  return serve(
    organizationRoutes(
      http,
      options.organizationOptions,
      undefined,
      options.invitationMail,
      options.roleEditor,
    ),
  )
}
