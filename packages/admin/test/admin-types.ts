import * as Admin from "@effect-auth-ui/admin"
import type { SubjectId } from "@yielded/auth/Schema"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

const summary = Admin.makeUserSchema({ username: Schema.String })
const profile = Admin.makeUserSchema({
  username: Schema.String,
  newsletter: Schema.Boolean,
  bio: Schema.optionalKey(Schema.String),
  birthDate: Schema.DateFromString,
})
declare const actor: SubjectId
declare const source: Admin.Source<typeof profile.Type, typeof summary.Type>
const requireSession = Effect.succeed({ subjectId: actor })
const api = Admin.make({ requireSession, source, userSchema: profile, searchSchema: summary })

export const check = Effect.gen(function* () {
  const results = yield* api.searchUsers("Ada")
  const user = yield* api.getUser(actor)
  const date: Date | undefined = user?.birthDate
  const bio: string | undefined = user?.bio
  const subscriber: boolean | undefined = user?.newsletter
  const name: string | undefined = results[0]?.username
  const id: SubjectId | undefined = results[0]?.subjectId
  // @ts-expect-error Detail-only fields are not available in search results.
  void results[0]?.birthDate
  // @ts-expect-error The application did not select the default email field.
  void user?.email
  return { date, bio, subscriber, name, id }
})

// @ts-expect-error Yielded owns the subject identifier.
Admin.makeUserSchema({ subjectId: Schema.String })
// @ts-expect-error Search must supply full profiles when no summary schema is provided.
Admin.make({ requireSession, source, userSchema: profile })
