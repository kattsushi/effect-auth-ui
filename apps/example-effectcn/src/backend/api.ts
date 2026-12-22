import { SqliteClient } from "@effect/sql-sqlite-node"
import type { EmailDelivery } from "@yielded/auth"
import { portableApi } from "./portable.ts"

export function api(
  origin: string,
  filename: string,
  delivery?: EmailDelivery.EmailDelivery["Service"],
) {
  return portableApi(origin, SqliteClient.layer({ filename }), undefined, delivery)
}
