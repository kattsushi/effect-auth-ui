import type * as MutationHttp from "../account/mutation-http.ts"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import * as Qadi from "@qadi/core"
import * as HttpMembership from "./http-membership.ts"
import * as Membership from "@effect-auth-ui/organizations/Membership"
import * as Array from "effect/Array"
import * as String from "effect/String"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

export const initializeMembership = Membership.initialize
const unavailable = () => new Authorization.AuthorizationUnavailable()

// Resolve only this organization's catalog. No assignments or graphs survive a request.
const resolveRoles: Membership.ResolveRoles = (definitions) =>
  Effect.gen(function* () {
    const graph = yield* Qadi.resolveRoleGraph(
      Array.map(definitions, (role) => ({
        name: role.id,
        inherits: role.inherits,
        permissions: Array.map(role.actions, (action) => Qadi.permission("Organization", action)),
      })),
    ).pipe(Effect.mapError(unavailable))
    const effective = new Map<string, ReadonlyArray<string>>()
    for (const role of graph) {
      effective.set(
        role.name,
        Array.map(Array.fromIterable(Qadi.flattenPermissions(role)), (key) =>
          String.slice(key, "Organization:".length),
        ),
      )
    }
    const check: Effect.Success<ReturnType<Membership.ResolveRoles>>["check"] = (
      id,
      { scope, action },
      assigned,
    ) => {
      if (scope._tag !== "Organization" || action.includes(":")) return Effect.succeed(false)
      const roles = Array.filter(graph, (role) => assigned.includes(role.name))
      const subject = Qadi.fromRoles({ id, roles })
      return Qadi.check(Qadi.hasPermission(Qadi.permission("Organization", action))).pipe(
        Effect.provide(Layer.merge(Qadi.currentSubjectLayer(subject), Qadi.EvaluationServicesNone)),
        Effect.mapError(unavailable),
      )
    }
    return { effective, check }
  })

export const organizationPolicy = { resolveRoles }
export type Options<E, R> = Omit<Membership.Options<E, R>, "resolveRoles">
export const makeMembership = <E, R>(options: Options<E, R>) =>
  Membership.make({ ...options, ...organizationPolicy })

// Supply a live session Effect, never a subject or session ID from the browser.
export const membershipRoutes = <I, E extends { readonly _tag: string }, R>(
  http: MutationHttp.ProtectedHttp<I>,
  options: Options<E, R>,
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const organizations = yield* makeMembership(options)
      return HttpMembership.routes(http, { organizations })
    }),
  )
