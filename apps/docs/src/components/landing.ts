class IdentityHome extends HTMLElement {
  private observer?: MutationObserver

  disconnectedCallback() {
    this.observer?.disconnect()
  }

  connectedCallback() {
    const states: string[] = JSON.parse(this.dataset.states!)
    const stage = this.querySelector<HTMLElement>("#preview")!
    const frame = stage.querySelector("iframe")
    const cards = [...this.querySelectorAll<HTMLElement>("article[data-id]")]
    const command = this.querySelector<HTMLElement>(".command code")!
    const notice = this.querySelector<HTMLElement>(".command + small")!
    const library = () => this.querySelector<HTMLInputElement>("input:checked")!
    let current = cards[0]!

    const update = () => {
      const { dataset, value } = library()
      const path = dataset.path!
      this.querySelector<HTMLAnchorElement>(".start")!.href = path + "getting-started/"
      this.querySelector<HTMLAnchorElement>("[data-setup]")!.href = path + "#install-with-" + value
      this.querySelector("[data-library]")!.textContent = dataset.label!
      this.querySelector("[data-name]")!.textContent = current.dataset.title!
      command.textContent = current.dataset[value]!
      notice.textContent = ""
      for (const card of cards) {
        card.querySelector("a")!.href = path + card.dataset.id + "/"
      }
      for (const link of this.querySelectorAll<HTMLAnchorElement>("a[data-guide]")) {
        link.href = path + link.dataset.guide + "/"
      }
      for (const block of stage.querySelectorAll<HTMLElement>("[data-usage]")) {
        block.hidden = block.dataset.usage !== current.dataset.id
      }
    }

    const sync = () => {
      const label = (frame?.contentDocument ?? stage).querySelector<HTMLElement>(
        "[data-account-view]",
      )?.dataset.accountView
      if (!label) return
      const index = states.findIndex((state) => state === label)
      current = cards[Math.max(0, index)]!
      update()
    }
    const connect = () => {
      this.observer?.disconnect()
      this.observer = new MutationObserver(sync)
      this.observer.observe(frame?.contentDocument ?? stage.querySelector(".canvas")!, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-account-view"],
      })
      sync()
    }
    if (frame) frame.addEventListener("load", connect)
    connect()
    update()

    this.querySelector("fieldset")!.onchange = () => {
      update()
      if (frame) {
        frame.title = library().dataset.label + " account preview"
        frame.src =
          import.meta.env.BASE_URL + "installed/" + library().value + "/?view=" + current.dataset.id
      }
    }
    const preview = () => {
      stage.querySelector<HTMLButtonElement>('[role="tab"]')!.click()
      stage.focus({ preventScroll: true })
      stage.scrollIntoView({ block: "center" })
    }
    this.querySelector<HTMLAnchorElement>("[data-demo]")!.onclick = (event) => {
      event.preventDefault()
      preview()
    }
    cards.forEach((card, index) => {
      card.querySelector("button")!.onclick = () => {
        preview()
        const target = frame?.contentDocument ?? document
        target.dispatchEvent(new CustomEvent("account:preview", { detail: states[index] }))
      }
    })
    this.querySelector<HTMLButtonElement>(".command button")!.onclick = async () => {
      const text = command.textContent!
      try {
        await navigator.clipboard.writeText(text)
        if (command.textContent === text) notice.textContent = "Copied."
      } catch {
        if (command.textContent !== text) return
        window.getSelection()?.selectAllChildren(command)
        notice.textContent = "Command selected. Copy it with your device’s copy action."
      }
    }
  }
}

customElements.define("identity-home", IdentityHome)
