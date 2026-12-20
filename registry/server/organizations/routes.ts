import type * as MutationHttp from "../account/mutation-http.ts"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { initializeMembership, membershipRoutes } from "./membership.ts"
import { initializeInvitations, invitationsRoutes, type InvitationOptions } from "./invitations.ts"
import {
  initializeRoleEditor,
  makeRoleEditor,
  roleEditorRoutes,
  type EditorOptions,
} from "./role-editor.ts"
import { searchRoutes } from "./search.ts"

export const initializeOrganizations = Effect.gen(function* () {
  yield* initializeMembership
  yield* initializeInvitations
  yield* initializeRoleEditor
})

export const organizationRoutes = <I, E extends { readonly _tag: string }, R>(
  http: MutationHttp.ProtectedHttp<I>,
  options: EditorOptions<E, R> & Omit<InvitationOptions<E, R>, "loadRoles">,
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const editor = yield* makeRoleEditor(options)
      const shared = { ...options, loadRoles: editor.loadRoles }
      return Layer.mergeAll(
        membershipRoutes(http, shared),
        invitationsRoutes(http, shared),
        searchRoutes(http, shared),
        roleEditorRoutes(http, editor),
      )
    }),
  )
