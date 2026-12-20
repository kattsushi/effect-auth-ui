import type * as MutationHttp from "../account/mutation-http.ts"
import * as HttpInvitations from "./http-invitations.ts"
import * as Invitations from "@effect-auth-ui/organizations/Invitations"
import type { SubjectId } from "@yielded/auth/Schema"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { organizationPolicy, type Options } from "./membership.ts"

export const initializeInvitations = Invitations.initialize
export const makeInvitations = <E, R, EmailError = unknown>(
  options: Options<E, R> & {
    readonly verifiedEmail?: (id: SubjectId) => Effect.Effect<string | null, EmailError>
  },
) => Invitations.make({ ...options, ...organizationPolicy })
export type InvitationOptions<E, R> = Options<E, R> & {
  readonly verifiedEmail: (id: SubjectId) => Effect.Effect<string | null, { readonly _tag: string }>
  readonly notify: HttpInvitations.Options<R>["notify"]
}

// Use the same verified address lookup for the inbox and transactional acceptance.
export const invitationsRoutes = <I, E extends { readonly _tag: string }, R>(
  http: MutationHttp.ProtectedHttp<I>,
  options: InvitationOptions<E, R>,
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const organizations = yield* makeInvitations(options)
      return HttpInvitations.routes(http, {
        organizations,
        identity: options,
        notify: options.notify,
      })
    }),
  )
