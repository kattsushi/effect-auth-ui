import { isDeepStrictEqual } from "node:util"
import { none as noRetries } from "@distilled.cloud/cloudflare/Retry"
import { getBetaWorker } from "@distilled.cloud/cloudflare/workers"
import {
  getAccessApplicationForAccount,
  getAccessApplicationPolicyForAccount,
  listAccessApplicationPoliciesForAccount,
} from "@distilled.cloud/cloudflare/zero-trust"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import { inspectTarget } from "./evidence.mjs"

const empty = (items) => Array.isArray(items) && items.length === 0
const single = (items) => Array.isArray(items) && items.length === 1
const only = (obj, keys) =>
  obj !== null &&
  typeof obj === "object" &&
  !Array.isArray(obj) &&
  Object.keys(obj).every((key) => keys.includes(key))

function address(value) {
  if (typeof value !== "string" || value.length > 254) return false
  const [local, domain, extra] = value.split("@")
  return (
    extra === undefined &&
    local.length <= 64 &&
    local.split(".").every((part) => /^[a-z0-9_+-]+$/.test(part)) &&
    domain?.includes(".") &&
    domain.split(".").every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) &&
    /\.[a-z]{2,}$/.test(domain)
  )
}

function matches(policy, expected) {
  if (
    !only(policy, [
      "id",
      "name",
      "decision",
      "include",
      "require",
      "exclude",
      "precedence",
      "account_id",
      "created_at",
      "updated_at",
      "session_duration",
    ]) ||
    policy.id !== expected.policyId ||
    ("account_id" in policy && policy.account_id !== expected.accountId) ||
    ("precedence" in policy && policy.precedence !== 1) ||
    policy.decision !== "allow" ||
    !empty(policy.require) ||
    !empty(policy.exclude) ||
    !Array.isArray(policy.include)
  )
    return false
  const remaining = new Set(expected.emails)
  for (const rule of policy.include) {
    if (
      !only(rule, ["email"]) ||
      !only(rule.email, ["email"]) ||
      !remaining.delete(rule.email.email)
    )
      return false
  }
  return remaining.size === 0
}

function attached(app, expected) {
  const destination = app.destinations?.[0]
  const policy = app.policies?.[0]
  return (
    only(app, [
      "id",
      "name",
      "type",
      "aud",
      "domain",
      "destinations",
      "policies",
      "options_preflight_bypass",
      "created_at",
      "updated_at",
      "session_duration",
    ]) &&
    typeof app.domain === "string" &&
    app.domain.trim().length > 0 &&
    (!("options_preflight_bypass" in app) || app.options_preflight_bypass === false) &&
    only(destination, ["type", "worker_id", "overrides"]) &&
    (!("overrides" in destination) || empty(destination.overrides)) &&
    single(app.policies) &&
    ((only(policy, ["id"]) && policy.id === expected.policyId) || matches(policy, expected))
  )
}

function complete(info) {
  return (
    only(info, ["page", "per_page", "count", "total_count", "total_pages"]) &&
    info.page === 1 &&
    info.per_page === 100 &&
    info.count === 1 &&
    info.total_count === 1 &&
    info.total_pages === 1
  )
}

const reject = () => Effect.fail(new Error("Unverified email policy"))

// Check the original envelope: SDK union decoding can discard extra rule keys.
// Require the SDK view to agree with that validated wire data as well.
function sdkShape(value) {
  if (Array.isArray(value)) return value.map(sdkShape)
  if (!value || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase()),
      sdkShape(item),
    ]),
  )
}

function checked(operation, validate, paged = false) {
  return (request) =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient
      let verified = false
      let wire
      const observed = HttpClient.tap(client, (response) =>
        Effect.gen(function* () {
          const body = JSON.parse(yield* response.text)
          wire = paged ? { result: body.result, result_info: body.result_info } : body.result
          verified =
            response.status === 200 &&
            body.success === true &&
            empty(body.errors) &&
            only(body, ["success", "errors", "messages", "result", "result_info"]) &&
            (paged ? complete(body.result_info) : !("result_info" in body)) &&
            validate(body.result)
        }),
      )
      const decoded = yield* operation(request).pipe(
        Effect.provideService(HttpClient.HttpClient, observed),
      )
      if (!verified) return yield* reject()
      const agrees =
        operation === getBetaWorker
          ? wire.id === decoded.id && wire.name === decoded.name
          : // SDK objects materialize absent optional fields as undefined.
            isDeepStrictEqual(sdkShape(wire), JSON.parse(JSON.stringify(decoded)))
      if (!agrees) return yield* reject()
      return decoded
    })
}

export function inspectEmailPolicy(config) {
  return Effect.gen(function* () {
    const { accountId, workerId, appId, audience, policyId, emails } = config
    if (
      ![accountId, workerId, appId, audience, policyId].every(
        (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id),
      ) ||
      !Array.isArray(emails) ||
      !emails.length ||
      emails.length > 100 ||
      new Set(emails).size !== emails.length ||
      ![...emails].every(address)
    )
      return yield* reject()
    const expected = { accountId, policyId, emails: [...emails] }
    yield* inspectTarget(config, undefined, {
      getBetaWorker: checked(getBetaWorker, () => true),
      getAccessApplicationForAccount: checked(getAccessApplicationForAccount, (app) =>
        attached(app, expected),
      ),
    })
    const list = checked(
      listAccessApplicationPoliciesForAccount,
      (rows) => single(rows) && matches(rows[0], expected),
      true,
    )
    const get = checked(getAccessApplicationPolicyForAccount, (row) => matches(row, expected))
    yield* list({ accountId, appId, page: 1, perPage: 100 })
    yield* get({ accountId, appId, policyId })
    return { status: "matched" }
  }).pipe(noRetries, Effect.catchCause(reject))
}
