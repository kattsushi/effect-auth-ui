import { expect, it } from "@effect/vitest"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { SubjectId } from "@yielded/auth/Schema"
import { SessionId } from "@yielded/auth/Sessions"
import * as Effect from "effect/Effect"
import * as Membership from "../src/Membership.js"

it.effect("projects only authorized members and rechecks the actor on every listing", () =>
  Effect.gen(function* () {
    yield* Membership.initialize
    const owner = SubjectId.make("owner")
    const other = SubjectId.make("other")
    let actor = owner
    const options = {
      requireSession: Effect.sync(() => ({ subjectId: actor, sessionId: SessionId.make("s") })),
      isActive: () => Effect.succeed(true),
      resolveRoles: () =>
        Effect.succeed({ effective: new Map(), check: () => Effect.succeed(false) }),
    }
    const plain = yield* Membership.make(options)
    const { organizationId } = yield* plain.create({ name: "First" })
    yield* plain.changeRoles(organizationId, owner, ["member"])
    const member = { subjectId: owner, isOwner: true, roles: ["member"] }
    expect(yield* plain.listMembers(organizationId)).toStrictEqual([member])
    const calls: Array<unknown> = []
    const identity = { name: "Alex", email: "alex@example.test", avatar: "/avatars/alex" }
    let available = true
    const team = yield* Membership.make({
      ...options,
      memberIdentities: (scope) => {
        calls.push(scope)
        const profile = { ...identity, internal: "private", isOwner: false, subjectId: other }
        return Effect.succeed(
          new Map(
            available
              ? [
                  [owner, profile],
                  [other, profile],
                ]
              : [],
          ),
        )
      },
    })
    const list = team.listMembers(organizationId)
    expect(yield* list).toStrictEqual([{ ...member, ...identity }])
    expect(calls).toStrictEqual([{ actor: owner, organizationId, subjectIds: [owner] }])
    available = false
    expect(yield* list).toStrictEqual([member])
    actor = other
    yield* plain.create({ name: "Second" })
    expect((yield* Effect.flip(list))._tag).toBe("PermissionDenied")
    expect(calls).toHaveLength(2)
  }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
)
