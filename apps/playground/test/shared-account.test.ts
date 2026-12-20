import { expect, it } from "@effect/vitest"
import { initial, Message, transition } from "../../../registry/ui/effect-auth-ui/account/state.ts"

it("runs account transitions without a renderer and ignores stale or duplicate events", () => {
  const restored = Message.Settled({ id: initial.id, outcome: { screen: "login", notice: "" } })
  const idle = transition(initial, restored).model
  expect(idle).toEqual({ id: 1, pending: false, page: { screen: "login", notice: "" } })
  expect(transition(idle, restored).model).toBe(idle)

  const login = transition(idle, Message.Submit())
  expect(login).toEqual({
    model: { id: 2, pending: true, page: idle.page },
    action: "login",
  })
  for (const message of [Message.Submit(), Message.Switch(), restored]) {
    const ignored = transition(login.model, message)
    expect(ignored.model).toBe(login.model)
    expect(ignored.action).toBeUndefined()
  }

  const unavailable = transition(
    login.model,
    Message.Settled({ id: 2, outcome: { screen: "unavailable", notice: "Try again." } }),
  ).model
  expect(transition(unavailable, Message.Switch()).model).toBe(unavailable)
  expect(transition(unavailable, Message.Submit()).action).toBe("restore")
})
