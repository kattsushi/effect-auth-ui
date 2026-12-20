import type * as MutationHttp from "../account/mutation-http.ts"
import * as HttpRoleEditor from "./http-role-editor.ts"
import * as RoleEditor from "@effect-auth-ui/organizations/RoleEditor"
import { organizationPolicy, type Options } from "./membership.ts"

export const initializeRoleEditor = RoleEditor.initialize
export type EditorOptions<E, R> = Omit<Options<E, R>, "loadRoles"> & {
  readonly roleEditor: RoleEditor.Config
}

// Pass the returned loadRoles to both membership and invitations.
export const makeRoleEditor = <E, R>(options: EditorOptions<E, R>) =>
  RoleEditor.make({ ...options, ...organizationPolicy })

export const roleEditorRoutes = <I, R>(
  http: MutationHttp.ProtectedHttp<I>,
  organizations: HttpRoleEditor.Operations<R>,
) => HttpRoleEditor.routes(http, { organizations })
