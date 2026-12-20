import { SessionId, SubjectId } from "@effect-auth-ui/core/Identity"
import { expect, it } from "@effect/vitest"
import * as Schema from "effect/Schema"

it("accepts nonempty subject IDs without rewriting them", () => {
  expect(SubjectId.make("subject:42")).toBe("subject:42")
  expect(Schema.is(SubjectId)("")).toBe(false)
  expect(Schema.is(SubjectId)(42)).toBe(false)
})

it("accepts nonempty session IDs without rewriting them", () => {
  expect(SessionId.make("session:42")).toBe("session:42")
  expect(Schema.is(SessionId)("")).toBe(false)
  expect(Schema.is(SessionId)(42)).toBe(false)
})
