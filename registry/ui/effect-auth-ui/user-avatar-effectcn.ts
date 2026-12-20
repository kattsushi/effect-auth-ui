import type * as Html from "effect/ui/html/Html"
import * as Avatar from "effect/ui/kit/Avatar"
import { AvatarFallback, AvatarImage, AvatarRoot } from "#ui/avatar"

export function UserAvatar<Msg>(
  h: Html.H<Msg>,
  user: { name: string; email: string; image?: string },
  key?: string,
) {
  const name = user.name.trim() || user.email
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase()
  return Avatar.Avatar(h, {
    key,
    props: { src: user.image || undefined },
    view: (avatar) =>
      AvatarRoot(h, avatar, { variant: "brand" }).children(
        AvatarImage(h, avatar, { alt: name }),
        AvatarFallback(h, avatar)?.children(initials),
      ),
  })
}
