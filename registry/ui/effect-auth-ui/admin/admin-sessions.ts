import type * as Html from "effect/ui/html/Html"
import { changeControls, type ChangeMessages, type ChangeProps } from "./admin-confirm.ts"
import type { AdminUser } from "./admin-types.ts"

export interface AdminSession {
  readonly sessionId: string
  readonly issuedAt: number
  readonly expiresAt: number
  readonly absoluteExpiresAt: number
}

const english = {
  sessions: "Sessions",
  noSessions: "No sessions found.",
  issued: "Issued",
  expires: "Expires",
  absoluteExpiry: "Absolute expiry",
  revoke: "Revoke session",
  loadMore: "Load more sessions",
  revokeAll: "Revoke all sessions",
  session: (number: number) => `Session ${number}`,
  issuedContext: (date: string) => ` issued ${date}`,
}

export type SessionsMessages = ChangeMessages & typeof english

export interface SessionsProps<Msg> extends ChangeProps<Msg> {
  readonly messages?: Partial<SessionsMessages>
  readonly locale?: string
  readonly model: ChangeProps<Msg>["model"] & {
    readonly sessions: ReadonlyArray<AdminSession>
    readonly nextCursor?: string | undefined
  }
  readonly actions: ChangeProps<Msg>["actions"] & { readonly more: Msg }
}

export function Sessions<Msg>(
  h: Html.H<Msg>,
  props: SessionsProps<Msg>,
  user: Pick<AdminUser, "subjectId" | "email">,
) {
  const text = { ...english, ...props.messages }
  const { model, actions } = props
  const formatter = props.locale
    ? new Intl.DateTimeFormat(props.locale, {
        dateStyle: "medium",
        timeStyle: "long",
        timeZone: "UTC",
      })
    : undefined
  const date = (time: number) => (formatter ? formatter.format(time) : new Date(time).toISOString())
  const { subjectId } = user
  const { button, disabled, change } = changeControls(h, props, user)
  return h.section.children(
    h.h3(text.sessions),
    model.sessions.length === 0
      ? !model.busy && h.p(text.noSessions)
      : h.ul.class("admin-sessions").children(
          ...model.sessions.map((session, index) => {
            const issued = date(session.issuedAt)
            return h.li.children(
              h.h4(text.session(index + 1)),
              h.dl
                .class("admin-fields")
                .children(
                  h.dt(text.issued),
                  h.dd(issued),
                  h.dt(text.expires),
                  h.dd(date(session.expiresAt)),
                  h.dt(text.absoluteExpiry),
                  h.dd(date(session.absoluteExpiresAt)),
                ),
              change(
                text.revoke,
                { kind: "revoke", sessionId: session.sessionId, subjectId },
                text.issuedContext(issued),
              ),
            )
          }),
        ),
    model.nextCursor !== undefined &&
      button.disabled(disabled).on("click", actions.more).children(text.loadMore),
    model.sessions.length > 0 && change(text.revokeAll, { kind: "revokeAll", subjectId }),
  )
}
