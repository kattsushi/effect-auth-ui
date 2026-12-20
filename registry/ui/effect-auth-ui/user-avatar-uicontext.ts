import type * as Html from "effect/ui/html/Html"
import { Avatar } from "../uicontext/components/Glyph.ts"

export function UserAvatar<Msg>(
  h: Html.H<Msg>,
  user: { name: string; email: string; image?: string },
) {
  return Avatar(h, { id: user.email, name: user.name || user.email, image: user.image }, 36)
}
