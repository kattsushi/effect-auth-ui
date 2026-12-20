import * as AccountServer from "./mail.ts"
import {
  Auth,
  type AuthContract,
  Email,
  Password,
  Sessions,
  type Schema as AuthSchema,
} from "@yielded/auth"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as Schema from "effect/Schema"

type Fields = Readonly<Record<PropertyKey, Schema.Codec<unknown, unknown>>>

// Use the same profile as the browser. Supply persistence and delivery in the host.
export function makeAccountServer<
  R extends Fields,
  C extends Fields,
  A extends AuthContract.ActionDefinitions,
>(
  profile: {
    readonly AuthApi: ReturnType<typeof AuthContract.make<string, Schema.Struct<C>, A>>
    readonly Registration: Schema.Struct<R>
  },
  options: { readonly reset: Password.PasswordManagementOptions<Schema.Struct<R>>["reset"] },
) {
  const sessions = Sessions.stateful()
  const strategies = {
    addresses: Email.makeAddresses({
      addresses: { maximumEvidenceAgeMillis: 300_000, requireImmediateInvalidation: true },
    }),
    password: Password.make({ registration: profile.Registration, reset: options.reset }),
  }
  const account = Auth.make(profile.AuthApi, { sessions, strategies })
  return { account, sessions }
}

type SessionLayer<Claims extends Schema.Codec<unknown, unknown>, Id extends string> = ReturnType<
  ReturnType<typeof Sessions.make<Claims, Id>>["layer"]
>

/** Confirm only the existing email selected from the authenticated session. */
export function verifyExistingEmail<
  Claims extends Schema.Codec<unknown, unknown>,
  Id extends string,
>(
  sessions: ReturnType<typeof Sessions.make<Claims, Id>>,
  options: {
    readonly policy: Sessions.SessionConfiguration["policy"]
    readonly email: (claims: Claims["Type"]) => AuthSchema.Email | undefined
  },
): Layer.Layer<
  Email.EmailAddressPersistence | Email.EmailActionEvidence,
  Layer.Error<SessionLayer<Claims, Id>>,
  | Layer.Services<SessionLayer<Claims, Id>>
  | Email.EmailAddressPersistence
  | Sessions.AuthenticationAuthority
> {
  const evidence = Layer.effect(
    Email.EmailActionEvidence,
    Effect.gen(function* () {
      const strategy = yield* sessions.SessionStrategy
      const authority = yield* Sessions.AuthenticationAuthority
      return Email.EmailActionEvidence.of({
        verify: Effect.fn(function* ({ invocation, challenge }) {
          const request = yield* Effect.serviceOption(Auth.AuthRequest)
          const credential = Option.isSome(request) ? request.value.credentials.session : undefined
          if (
            credential === undefined ||
            invocation._tag !== "Authenticated" ||
            challenge.action !== "verify-address" ||
            challenge.targetIdentifierRevision === undefined ||
            challenge.sourceCredentialId !== undefined
          )
            return yield* Email.EmailActionRequired.make({})
          const { inspection } = yield* sessions.inspectInvocation(invocation, credential).pipe(
            Effect.provideService(sessions.SessionStrategy, strategy),
            Effect.mapError(() => Email.EmailActionRequired.make({})),
          )
          if (
            inspection.session.subjectId !== invocation.subjectId ||
            inspection.session.sessionId !== invocation.sessionId ||
            options.email(inspection.session.claims) !== challenge.target.value
          )
            return yield* Email.EmailActionRequired.make({})
          // Bind the inspected proofs to this confirmation, preserving times and every revision.
          const original = inspection.provenance.evidence
          const requirement = yield* authority
            .requirements(original)
            .pipe(Effect.mapError(() => Email.EmailActionRequired.make({})))
          return {
            requirement,
            evidence: {
              ...original,
              flowId: Sessions.AuthenticationFlowId.make(challenge.commandId),
              bindingDigest: challenge.bindingDigest,
            },
          }
        }),
      })
    }),
  ).pipe(Layer.provide(sessions.layer(options.policy(sessions.moduleId))))

  return Layer.merge(AccountServer.ownAddress, evidence)
}
