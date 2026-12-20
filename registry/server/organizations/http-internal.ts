import * as MutationHttp from "../account/mutation-http.ts"
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

export const EmptyBody = Schema.Record(Schema.String, Schema.Never)

type Failure = { readonly _tag: string }
export type Operation<A, R> = Effect.Effect<A, Failure, R>

export const post = <I>(http: MutationHttp.ProtectedHttp<I>) =>
  MutationHttp.post(http, "/auth/organizations", ({ _tag, reason }) => {
    if (_tag !== "OrganizationError") return undefined
    switch (reason) {
      case "InvalidInput":
        return { status: 400, error: reason }
      case "CreationDisabled":
      case "InactiveSubject":
        return { status: 403, error: "Forbidden" }
      case "NotFound":
        return { status: 404, error: reason }
      case "Conflict":
      case "InvitationPending":
      case "AlreadyMember":
      case "LastOwner":
      case "OrganizationLimit":
      case "MembershipLimit":
      case "SlugTaken":
        return { status: 409, error: reason }
      default:
        return undefined
    }
  })
