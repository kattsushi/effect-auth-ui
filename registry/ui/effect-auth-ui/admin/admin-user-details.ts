import type * as Html from "effect/ui/html/Html"
import { changeControls, type ChangeMessages, type ChangeProps } from "./admin-confirm.ts"
import type { AdminUser } from "./admin-types.ts"

const english = {
  details: "User details",
  displayName: "Display name",
  email: "Email",
  status: "Status",
  admin: "Admin",
  yes: "Yes",
  no: "No",
  removeAdmin: "Remove admin",
  grantAdmin: "Grant admin",
}

export type UserDetailsMessages = ChangeMessages & typeof english

export interface UserDetailsProps<Msg> extends ChangeProps<Msg> {
  readonly messages?: Partial<UserDetailsMessages>
  readonly model: ChangeProps<Msg>["model"] & {
    readonly isAdmin: boolean
    readonly additionalFields: ReadonlyArray<{ readonly label: string; readonly value: string }>
  }
}

export function UserDetails<Msg>(h: Html.H<Msg>, props: UserDetailsProps<Msg>, user: AdminUser) {
  const text = { ...english, ...props.messages }
  const { model } = props
  const { subjectId } = user
  const { change } = changeControls(h, props, user)
  return h.section.children(
    h.h2(text.details),
    h.dl
      .class("admin-fields")
      .children(
        h.dt(text.displayName),
        h.dd(user.displayName),
        h.dt(text.email),
        h.dd(user.email),
        h.dt(text.status),
        h.dd(user.status),
        h.dt(text.admin),
        h.dd(model.isAdmin ? text.yes : text.no),
        ...model.additionalFields.flatMap(({ label, value }) => [h.dt(label), h.dd(value)]),
      ),
    model.isAdmin
      ? change(text.removeAdmin, { kind: "remove", subjectId })
      : change(text.grantAdmin, { kind: "grant", subjectId }),
  )
}
