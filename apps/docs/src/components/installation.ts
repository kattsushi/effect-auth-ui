import registry from "../../../../registry.json"

export type Control = "user-avatar" | "user-button" | "settings" | "organization-switcher"

export function installation(
  variant: "uicontext" | "effectcn",
  view?: "sign-in" | "sign-up" | "session" | Control,
) {
  const views = view ? [view] : ["sign-in", "sign-up", "session"]
  const names = views.map((name) => `@${registry.name}/${variant}/${name}`)
  const cli = "pnpm dlx shadcn@latest"
  const url = "https://effect-auth-ui.dev/r/{name}.json"
  const register = [
    `${cli} registry add "@${registry.name}=${url}"`,
    ...(variant === "effectcn" ? ["'@effectcn=https://www.effectcn.com/r/{name}.json'"] : []),
  ].join(" ")
  const command = `${cli} add ${names.join(" ")}`
  return { register, command }
}
