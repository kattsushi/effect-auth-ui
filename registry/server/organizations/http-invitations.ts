import * as MutationHttp from "../account/mutation-http.ts"
import type { SubjectId } from "@yielded/auth/Schema"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Organizations from "@effect-auth-ui/organizations"
import type { InvitationStatus } from "@effect-auth-ui/organizations/Invitations"
import { EmptyBody, post, type Operation } from "./http-internal.ts"

export type Operations<R> = {
  readonly invite: (
    id: string,
    input: Organizations.InviteInput,
  ) => Operation<Organizations.Invitation, R>
  readonly invitationHistory?: (
    id: string,
  ) => Operation<ReadonlyArray<Organizations.Invitation & { readonly status: InvitationStatus }>, R>
  readonly rejectInvitation?: (invitationId: string) => Operation<void, R>
  readonly resendInvitation?: (
    id: string,
    invitationId: string,
  ) => Operation<Organizations.Invitation, R>
  readonly listInvitations: (id: string) => Operation<ReadonlyArray<Organizations.Invitation>, R>
  readonly listMyInvitations: () => Operation<ReadonlyArray<Organizations.Invitation>, R>
  readonly acceptInvitation: (invitationId: string) => Operation<void, R>
  readonly revokeInvitation: (id: string, invitationId: string) => Operation<void, R>
}

export type Options<R> = {
  readonly organizations: Operations<R>
  readonly identity: {
    readonly requireSession: Operation<{ readonly subjectId: SubjectId }, R>
    readonly verifiedEmail: (subjectId: SubjectId) => Operation<string | null, R>
  }
  readonly notify: (
    invitation: Organizations.Invitation,
  ) => Effect.Effect<"accepted" | "rejected" | "unknown", never, R>
}

export const routes = <I, R>(
  http: MutationHttp.ProtectedHttp<I>,
  { organizations, identity, notify }: Options<R>,
) => {
  const org = post(http)
  const organizationId = Organizations.OrganizationId
  const invitationId = Organizations.Invitation.fields.invitationId
  const ok = Effect.as({ ok: true })
  const { invitationHistory, rejectInvitation, resendInvitation } = organizations
  return HttpRouter.addAll([
    ...(invitationHistory
      ? [
          org("invitationHistory", Schema.Struct({ organizationId }), ({ organizationId }) =>
            invitationHistory(organizationId).pipe(Effect.map((invitations) => ({ invitations }))),
          ),
        ]
      : []),
    ...(rejectInvitation
      ? [
          org("rejectInvitation", Schema.Struct({ invitationId }), ({ invitationId }) =>
            rejectInvitation(invitationId).pipe(ok),
          ),
        ]
      : []),
    ...(resendInvitation
      ? [
          org(
            "resendInvitation",
            Schema.Struct({ organizationId, invitationId }),
            ({ organizationId, invitationId }) =>
              Effect.gen(function* () {
                const invitation = yield* resendInvitation(organizationId, invitationId)
                return { notification: yield* notify(invitation) }
              }),
          ),
        ]
      : []),
    org(
      "invite",
      Schema.Struct({ organizationId, ...Organizations.InviteInput.fields }),
      ({ organizationId, email, roles }) =>
        Effect.gen(function* () {
          const invitation = yield* organizations.invite(organizationId, { email, roles })
          // Notify after commit. An uncertain provider result is never retried automatically.
          const notification = yield* notify(invitation)
          return { invitation, notification }
        }),
    ),
    org("invitations", Schema.Struct({ organizationId }), ({ organizationId }) =>
      organizations
        .listInvitations(organizationId)
        .pipe(Effect.map((invitations) => ({ invitations }))),
    ),
    org(
      "revokeInvitation",
      Schema.Struct({ organizationId, invitationId }),
      ({ organizationId, invitationId }) =>
        organizations.revokeInvitation(organizationId, invitationId).pipe(ok),
    ),
    org("inbox", EmptyBody, () =>
      Effect.gen(function* () {
        const { subjectId } = yield* identity.requireSession
        const verified = (yield* identity.verifiedEmail(subjectId)) !== null
        const invitations = verified ? yield* organizations.listMyInvitations() : []
        return { verified, invitations }
      }),
    ),
    org("acceptInvitation", Schema.Struct({ invitationId }), ({ invitationId }) =>
      organizations.acceptInvitation(invitationId).pipe(ok),
    ),
  ]).pipe(http.middleware, Layer.provide(MutationHttp.transportErrors))
}
