import * as Authorization from "@effect-auth-ui/core/Authorization"
import * as Effect from "effect/Effect"
import type { SubjectId } from "@effect-auth-ui/core/Identity"

export type Identity = { readonly subjectId: SubjectId }
export const pageSize = 25

export const authorize = <E, R>(requireSession: Effect.Effect<Identity, E, R>, action: string) =>
  Effect.flatMap(requireSession, ({ subjectId }) =>
    Authorization.requirePermission(subjectId, { scope: { _tag: "Global" }, action }),
  )
