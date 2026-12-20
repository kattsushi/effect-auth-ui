import { readFile } from "node:fs/promises"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Function from "effect/Function"
import * as String from "effect/String"
import * as Localization from "../ui/auth/localization.ts"

const languageRange = /^([a-z0-9-]+|\*)(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/iu

const parseRange = (part: string) =>
  String.match(String.trim(part), languageRange).pipe(
    Option.map(([, tag = "", quality = "1"]) => ({
      tag: String.toLowerCase(tag),
      quality: Number(quality),
    })),
  )

const byQuality = Order.mapInput(
  Order.flip(Order.Number),
  (range: { readonly quality: number }) => range.quality,
)

// Equal weights keep the sender's order. A wildcard cannot override an explicit exclusion.
function requestLocale(header: string) {
  const ranges = Function.pipe(String.split(header, ","), Array.map(parseRange), Array.getSomes)
  const wildcard = Array.filter(
    ["en", "es"],
    (tag) => !Array.some(ranges, (range) => range.tag === tag),
  )
  return Function.pipe(
    ranges,
    Array.filter(({ quality }) => quality > 0),
    Array.sort(byQuality),
    Array.flatMap(({ tag }) => (tag === "*" ? wildcard : [tag])),
    Localization.preferred,
  )
}

export async function initialDocument(language: string) {
  const html = await readFile(new URL("../../dist/index.html", import.meta.url), "utf8")
  const browser = html.replace('<html lang="en">', '<html lang="en" data-browser-locale>')
  const spanish = html
    .replace("<title>Account</title>", "<title>Cuenta</title>")
    .replace("Loading account…", "Cargando la cuenta…")
    .replace("Checking session…", "Comprobando la sesión…")
  return (header?: string) => {
    if (language === "browser" || (language === "auto" && !header)) return browser
    const tag =
      language === "auto" ? requestLocale(header ?? "") : Localization.preferred([language])
    const shell = String.startsWith(tag, "es") ? spanish : html
    return shell.replace('<html lang="en">', `<html lang="${tag}">`)
  }
}
