import {
  Auth,
  AuthContract,
  Email,
  Operations,
  Password,
  Proofs,
  Schema as AuthSchema,
} from "@yielded/auth"
import * as Account from "@effect-auth-ui/account/Account"
import * as Schema from "effect/Schema"

// Registration fields are not session claims.
export const fields = {
  registration: Schema.Struct({
    displayName: Schema.Trimmed.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  }),
  claims: Schema.Struct({
    displayName: Schema.String,
    email: AuthSchema.Email,
  }),
} as const

export const RegisterResult = Schema.TaggedStruct("RegistrationAccepted", {})

const verification = {
  strategy: "addresses",
  mode: "mutation",
  error: Schema.Union([
    Auth.AuthenticationRequired,
    Email.EmailRejected,
    Email.EmailUnavailable,
    Email.EmailActionRequired,
    Email.EmailMethodUnsupported,
  ]),
} as const
const address = {
  flowId: Operations.RequestBindingFlowId,
  commandId: Email.EmailCommandId,
  email: Schema.String.check(Schema.isMaxLength(320)).pipe(Schema.decodeTo(AuthSchema.Email)),
}

type Fields = Readonly<Record<PropertyKey, Schema.Codec<unknown, unknown>>>

const registrationInput = <R extends Fields>(Registration: Schema.Struct<R>) =>
  Schema.Struct({
    requestId: Password.PasswordCommandId,
    email: address.email,
    newPassword: Schema.RedactedFromValue(Schema.String.check(Schema.isMaxLength(4096))),
    registration: Registration,
  })

type Sessions<Id extends string, C extends Fields> = ReturnType<
  typeof AuthContract.make<Id, Schema.Struct<C>>
>["sessions"]
const actions = <Id extends string, R extends Fields, C extends Fields>(
  sessions: Sessions<Id, C>,
  RegisterInput: ReturnType<typeof registrationInput<R>>,
) => ({
  beginEmailAddress: AuthContract.action({
    ...verification,
    credentials: true,
    payload: Schema.Struct({ flowId: address.flowId }),
    success: Operations.RequestBindingPublic,
  }),
  requestEmailVerification: AuthContract.action({
    ...verification,
    requestFields: { requestBinding: "request-binding" },
    payload: Schema.Struct({
      ...address,
      requestId: Proofs.ProofRequestId,
      locale: AuthSchema.Locale,
    }),
    success: Proofs.ProofRequestReceipt,
  }),
  completeEmailVerification: AuthContract.action({
    ...verification,
    credentials: true,
    replay: "single-use",
    requestFields: { requestBinding: "request-binding" },
    payload: Schema.Struct({
      ...address,
      reference: Proofs.ProofReference,
      secret: Schema.RedactedFromValue(Schema.String.check(Schema.isMaxLength(4096))),
    }),
    success: Schema.Struct({}),
  }),
  passwordSignIn: AuthContract.passwordSignIn(sessions, { strategy: "password" }),
  register: AuthContract.action({
    strategy: "password",
    mode: "mutation",
    replay: "idempotent",
    payload: RegisterInput,
    success: RegisterResult,
    error: Schema.Union([
      Password.PasswordRejected,
      Password.PasswordUnavailable,
      Password.PasswordActionRequired,
      Password.PasswordMethodUnsupported,
      Password.NewPasswordRejected,
      Password.PasswordCheckUnavailable,
    ]),
  }),
})

export interface Profile<Id extends string, R extends Fields, C extends Fields> {
  readonly AuthApi: ReturnType<
    typeof AuthContract.make<Id, Schema.Struct<C>, ReturnType<typeof actions<Id, R, C>>>
  >
  readonly Claims: Schema.Struct<C>
  readonly Registration: Schema.Struct<R>
  readonly RegisterInput: ReturnType<typeof registrationInput<R>>
  readonly RegisterResult: typeof RegisterResult
  readonly validRegistration: (input: unknown) => boolean
  readonly validLogin: (input: unknown) => boolean
}

/** Share the same profile between the browser and the server. Only claims are disclosed in sessions. */
type Schemas<R extends Fields, C extends Fields> = {
  readonly registration: Schema.Struct<R>
  readonly claims: Schema.Struct<C>
}

export function makeProfile(
  namespace?: string,
): Profile<string, typeof fields.registration.fields, typeof fields.claims.fields>
export function makeProfile<R extends Fields, C extends Fields>(
  namespace: string,
  schemas: Schemas<R, C>,
): Profile<string, R, C>
export function makeProfile<R extends Fields, C extends Fields>(
  namespace = "account",
  schemas?: Schemas<R, C>,
) {
  return schemas ? compose(namespace, schemas) : compose(namespace, fields)
}

function compose<Id extends string, R extends Fields, C extends Fields>(
  namespace: Id,
  { registration: Registration, claims: Claims }: Schemas<R, C>,
): Profile<Id, R, C> {
  const RegisterInput = registrationInput(Registration)
  const AuthApi = AuthContract.make(namespace, {
    claims: Claims,
    actions: (sessions) => actions<Id, R, C>(sessions, RegisterInput),
  })
  return {
    AuthApi,
    Claims,
    Registration,
    RegisterInput,
    RegisterResult,
    validRegistration: Account.validate(RegisterInput),
    validLogin: Account.validate(AuthApi.actions.passwordSignIn.route.operation.rpc.payloadSchema),
  } as const
}
