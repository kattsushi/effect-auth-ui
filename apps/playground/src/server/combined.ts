import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { adminRoutes } from "./admin.ts"
import { organizationRoutes, type OrganizationServerOptions } from "./organizations.ts"
import { server } from "./server.ts"

export function createCombinedHandler(
  options: OrganizationServerOptions & { readonly manageOrganizationRoles?: boolean },
) {
  const { http, serve } = server(options)
  return serve(
    Layer.unwrap(
      adminRoutes(
        http,
        options.roleEditor !== undefined && options.manageOrganizationRoles === true,
      ).pipe(
        Effect.map(({ routes, authorization }) =>
          Layer.merge(
            routes,
            organizationRoutes(
              http,
              options.organizationOptions,
              authorization,
              options.invitationMail,
              options.roleEditor,
            ),
          ),
        ),
      ),
    ),
  )
}
