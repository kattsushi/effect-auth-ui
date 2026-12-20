import * as Schema from "effect/Schema"

// Keep the existing structural brand so verified session IDs remain assignable.
export const SubjectId = Schema.NonEmptyString.pipe(Schema.brand("effect-auth/SubjectId"))
export type SubjectId = typeof SubjectId.Type

export const SessionId = Schema.NonEmptyString.pipe(Schema.brand("effect-auth/SessionId"))
export type SessionId = typeof SessionId.Type
