import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/** Never forward parse issues containing credentials to a renderer. */
export function validate<A, I>(schema: Schema.Codec<A, I>) {
  const decode = Schema.decodeUnknownOption(schema)
  return (input: unknown) => Option.isSome(decode(input))
}
