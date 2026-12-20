import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Organization, Roles, ok, post } from "./organization-membership-client.ts"
import type { makeVerification } from "./organization-verification.ts"

import {
  Inbox,
  Invitations,
  invitationCopy,
  invitationRequests,
} from "./organization-invitation-page.ts"
export {
  Inbox,
  Invitation,
  Invitations,
  InvitationStatus,
  invitationCopy,
} from "./organization-invitation-page.ts"

export const inbox = post("inbox", {}, Inbox)
export const { pending, history, reject, resend, send, revoke } = invitationRequests(post, ok)

export const VerificationAction = Schema.Literals(["refresh", "cancel", "request", "complete"])
export const verify = (
  verification: Effect.Success<ReturnType<typeof makeVerification>>,
  action: typeof VerificationAction.Type,
  email: string,
  locale: string,
  copy: typeof invitationCopy,
) =>
  Effect.gen(function* () {
    if (action === "refresh") return { inbox: yield* inbox, notice: copy.refreshed }
    if (action === "cancel") {
      verification.cancel()
      return { awaitingCode: false, notice: copy.canceled }
    }
    if (action === "request") {
      const requested = yield* verification.request(email, locale).pipe(Effect.isSuccess)
      return {
        awaitingCode: requested,
        notice: requested ? copy.requested : copy.requestFailed,
      }
    }
    if (!(yield* verification.complete)) return { notice: copy.verificationFailed }
    const updated = yield* inbox.pipe(
      Effect.catchIf(
        (error) => error !== 401,
        () => Effect.undefined,
      ),
    )
    return {
      awaitingCode: false,
      ...(updated ? { inbox: updated } : {}),
      notice: updated ? copy.verified : copy.verifiedReload,
    }
  })

export const accept = (invitationId: string) => post("acceptInvitation", { invitationId }, ok)

export const InvitationDraft = Schema.Struct({
  history: Schema.optionalKey(Schema.Boolean),
  target: Organization,
  ...Invitations.fields,
  email: Schema.String,
  selectedRoles: Roles,
})
