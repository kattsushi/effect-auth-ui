import type * as MutationHttp from "../account/mutation-http.ts"
import * as Layer from "effect/Layer"
import * as Membership from "./http-membership.ts"
import * as Invitations from "./http-invitations.ts"
import * as Search from "./http-search.ts"
import * as RoleEditor from "./http-role-editor.ts"

type Options<R> = Membership.Options<R> &
  Invitations.Options<R> &
  Search.Options<R> &
  RoleEditor.Options<R> & {
    readonly roleEditor?: boolean
    readonly globalSearch?: boolean
  }

export const routes = <I, R>(http: MutationHttp.ProtectedHttp<I>, options: Options<R>) =>
  Layer.mergeAll(
    Membership.routes(http, options),
    Invitations.routes(http, options),
    options.roleEditor ? RoleEditor.routes(http, options) : Layer.empty,
    options.globalSearch ? Search.routes(http, options) : Layer.empty,
  )
