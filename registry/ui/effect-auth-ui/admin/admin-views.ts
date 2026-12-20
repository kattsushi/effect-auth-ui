import type * as Html from "effect/ui/html/Html"
import { adminTabs } from "./admin-tabs.ts"
import type { AdminTab, AdminUser } from "./admin-types.ts"
import { UserList, type UserListMessages, type UserListProps } from "./admin-user-list.ts"
import {
  UserDetails,
  type UserDetailsMessages,
  type UserDetailsProps,
} from "./admin-user-details.ts"
import { Sessions, type SessionsMessages, type SessionsProps } from "./admin-sessions.ts"

export { UserList }
export type { AdminUser } from "./admin-types.ts"
export type { AdminSession } from "./admin-sessions.ts"
export type { AdminMutation } from "./admin-confirm.ts"

export type AdminModel = UserListProps<never>["model"] &
  UserDetailsProps<never>["model"] &
  SessionsProps<never>["model"] & {
    readonly notice: string
    readonly denied?: boolean
    readonly tab?: AdminTab
  }
export type AdminActions<Msg> = UserListProps<Msg>["actions"] &
  SessionsProps<Msg>["actions"] & { readonly tab?: (value: AdminTab) => Msg; readonly close?: Msg }

const english = {
  userAdministration: "User administration",
  working: "Working…",
  loadingUsers: "Loading users…",
  overview: "Overview",
  close: "Close",
  sessions: "Sessions",
  selectUser: "Select a user to see details.",
}

export type AdminMessages = typeof english &
  UserListMessages &
  UserDetailsMessages &
  SessionsMessages

export interface AdminProps<Msg> extends UserListProps<Msg> {
  readonly messages?: Partial<AdminMessages>
  readonly locale?: string
  readonly model: AdminModel
  readonly actions: AdminActions<Msg>
}

function details<Msg>(h: Html.H<Msg>, props: AdminProps<Msg>, user: AdminUser) {
  const panel = (value: AdminTab) =>
    value === "overview" ? UserDetails(h, props, user) : Sessions(h, props, user)
  if (!props.actions.tab) return [panel("overview"), panel("sessions")]
  const text = { ...english, ...props.messages }
  const value = props.model.tab ?? "overview"
  const locked = props.model.busy || !!props.model.confirm
  return adminTabs(h, {
    label: user.email,
    locked,
    close: props.actions.close,
    closeLabel: text.close,
    status: props.model.busy ? text.working : props.model.notice,
    value,
    items: [
      { value: "overview", label: text.overview, disabled: locked && value !== "overview" },
      { value: "sessions", label: text.sessions, disabled: locked && value !== "sessions" },
    ],
    onChange: props.actions.tab,
    panel,
  })
}

export function Admin<Msg>(h: Html.H<Msg>, props: AdminProps<Msg>) {
  const text = { ...english, ...props.messages }
  const { busy, notice, selected, denied } = props.model
  const loading = busy && !selected && props.model.users.length === 0
  const status = busy ? text.working : notice
  const modal =
    "modal" in adminTabs && props.actions.tab !== undefined && props.actions.close !== undefined
  return h.section
    .class("admin")
    .attrs({ "aria-label": text.userAdministration, "aria-busy": busy ? "true" : "false" })
    .children(
      h.p
        .attr("role", "status")
        .class(denied || loading ? "admin-state" : "admin-notice")
        .children(loading ? text.loadingUsers : status),
      !denied &&
        !loading &&
        h.div
          .class("admin-layout")
          .children(
            UserList(h, props),
            selected &&
              h.div
                .class(modal ? "admin-modal" : "admin-details")
                .children(details(h, props, selected)),
            !selected && !modal && h.p(text.selectUser),
          ),
    )
}
