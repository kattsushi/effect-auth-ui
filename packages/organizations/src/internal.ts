import type * as Authorization from "@effect-auth-ui/core/Authorization"
import type { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import {
  Organization,
  Error as OrganizationError,
  type Options,
  type CreateInput,
} from "./Organizations.js"

type Policy = (
  subjectId: SubjectId,
) => Effect.Effect<boolean, Authorization.AuthorizationUnavailable>
const limit = Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0)))
export const Config = Schema.Struct({
  allowCreation: Schema.optionalKey(
    Schema.Union([
      Schema.Boolean,
      Schema.declare((value): value is Policy => typeof value === "function"),
    ]),
  ),
  organizationLimit: limit,
  membershipLimit: limit,
  keepCurrentActiveOrganization: Schema.optionalKey(Schema.Boolean),
  allowLocalAdminManagement: Schema.optionalKey(Schema.Boolean),
  allowSlug: Schema.optionalKey(Schema.Boolean),
})
type ResolvedOptions = {
  readonly allowCreation: boolean | Policy
  readonly organizationLimit: number | undefined
  readonly membershipLimit: number | undefined
  readonly keepCurrentActiveOrganization: boolean
  readonly allowLocalAdminManagement: boolean
  readonly allowSlug: boolean
}

export const resolveOptions = (
  options: Options,
): Effect.Effect<ResolvedOptions, OrganizationError> =>
  Schema.decodeEffect(Config)(options, { onExcessProperty: "error" }).pipe(
    Effect.mapError(() => new OrganizationError({ reason: "InvalidOptions" })),
    Effect.map((config) => ({
      allowCreation: config.allowCreation ?? true,
      organizationLimit: config.organizationLimit,
      membershipLimit: config.membershipLimit,
      keepCurrentActiveOrganization: config.keepCurrentActiveOrganization ?? true,
      allowLocalAdminManagement: config.allowLocalAdminManagement ?? true,
      allowSlug: config.allowSlug ?? false,
    })),
  )

const { name, slug } = Organization.fields
const Creation = Schema.Struct({ name: Schema.Trim.pipe(Schema.decodeTo(name)), slug })

export const prepareCreation = (
  options: ResolvedOptions,
  subjectId: SubjectId,
  input: CreateInput,
): Effect.Effect<CreateInput, OrganizationError | Authorization.AuthorizationUnavailable> =>
  Effect.gen(function* () {
    const data = yield* Schema.decodeEffect(Creation)(input, { onExcessProperty: "error" }).pipe(
      Effect.mapError(() => new OrganizationError({ reason: "InvalidInput" })),
    )
    if (data.slug !== undefined && !options.allowSlug) {
      return yield* new OrganizationError({ reason: "InvalidInput" })
    }
    const policy = options.allowCreation
    const allowed = typeof policy === "function" ? yield* policy(subjectId) : policy
    if (allowed !== true) return yield* new OrganizationError({ reason: "CreationDisabled" })
    return data
  })
