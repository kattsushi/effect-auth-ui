import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { runInNewContext } from "node:vm"

const source = readFileSync(new URL("../infra/workers/demo-challenge.js", import.meta.url), "utf8")

test("dynamic Turnstile loads via explicit callback, never ready()", async () => {
  let script
  const window = { addEventListener() {} }
  const document = {
    currentScript: { getAttribute: () => "public" },
    createElement: () => ({ remove() {} }),
    head: {
      append: (s) => {
        script = s
      },
    },
  }
  const load = runInNewContext(source + "\nload", { document, window, setTimeout, clearTimeout })
  const first = load()
  const url = new URL(script.src)
  assert.equal(url.searchParams.get("render"), "explicit")
  const callback = url.searchParams.get("onload")
  assert.ok(callback)
  script.onerror()
  await assert.rejects(first)
  assert.equal(window[callback], undefined)
  const second = load()
  const api = {
    render() {},
    ready() {
      throw Error("dynamic script cannot use ready()")
    },
  }
  window.turnstile = api
  window[new URL(script.src).searchParams.get("onload")]()
  assert.equal(await second, api)
  assert.equal(await load(), api)
  assert.equal(window[callback], undefined)
})
