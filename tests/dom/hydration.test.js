import { test } from "node:test"
import assert from "node:assert/strict"
import { app, h, text } from "../../index.js"

let JSDOM
try {
  ;({ JSDOM } = await import("jsdom"))
} catch {
  JSDOM = null
}

const needDom = (t) => {
  if (!JSDOM) t.skip("jsdom is required for the DOM hydration tests")
}

function createEnv(html) {
  const dom = new JSDOM(html, { url: "http://localhost/", pretendToBeVisual: true })
  const { window } = dom
  const frames = []
  let nextId = 1

  globalThis.window = window
  globalThis.document = window.document
  globalThis.requestAnimationFrame = (callback) => {
    const id = nextId++
    frames.push({ id, callback })
    return id
  }
  globalThis.cancelAnimationFrame = (id) => {
    const index = frames.findIndex((frame) => frame.id === id)
    if (index >= 0) frames.splice(index, 1)
  }

  function flush() {
    while (frames.length) frames.shift().callback()
  }

  async function pump(ms) {
    const deadline = Date.now() + ms
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      flush()
    }
    flush()
  }

  return {
    window,
    document: window.document,
    frames,
    flush,
    pump,
    click(element) {
      element.dispatchEvent(
        new window.MouseEvent("click", { bubbles: true, cancelable: true })
      )
    },
    type(element, value) {
      element.value = value
      element.dispatchEvent(new window.Event("input", { bubbles: true }))
    },
  }
}

const listIds = (document) =>
  [...document.querySelectorAll("#items > li")].map((item) => item.dataset.id)

test("list example: reordered SSR items keep their nodes and keys", async (t) => {
  needDom(t)
  if (!JSDOM) return
  const env = createEnv(`<!doctype html><html><body><main id="app">
    <ul id="items">
      <li data-key="a" data-id="a">A</li>
      <li data-key="b" data-id="b">B</li>
      <li data-key="c" data-id="c">C</li>
    </ul>
  </main></body></html>`)
  const { document, flush, click } = env

  for (const item of document.querySelectorAll("#items > li")) {
    item.__marker = item.dataset.id
  }

  app({
    node: document.getElementById("app"),
    init: {
      items: [
        { id: "c", label: "C" },
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
    },
    view: (state) =>
      h("main", { id: "app" }, [
        h(
          "ul",
          { id: "items" },
          state.items.map((item) =>
            h(
              "li",
              { key: item.id, "data-key": item.id, "data-id": item.id },
              text(item.label)
            )
          )
        ),
        h(
          "button",
          {
            id: "reorder",
            onclick: (current) => ({
              ...current,
              items: [current.items[1], current.items[2], current.items[0]],
            }),
          },
          text("reorder")
        ),
      ]),
  })
  flush()

  assert.deepEqual(listIds(document), ["c", "a", "b"])
  const markerFor = (id) => document.querySelector(`li[data-id="${id}"]`).__marker
  assert.equal(markerFor("a"), "a")
  assert.equal(markerFor("b"), "b")
  assert.equal(markerFor("c"), "c")

  click(document.getElementById("reorder"))
  flush()

  assert.deepEqual(listIds(document), ["a", "b", "c"])
  assert.equal(markerFor("a"), "a")
  assert.equal(markerFor("b"), "b")
  assert.equal(markerFor("c"), "c")
})

test("hydration: pre-takeover typing and focus survive, matching attributes are not rewritten", async (t) => {
  needDom(t)
  if (!JSDOM) return
  const env = createEnv(`<!doctype html><html><body>
    <main id="app" class="page" data-x="1">
      <input id="name" type="text" class="name-input" placeholder="Name" value="">
      <p id="echo"></p>
      <button type="button" id="add">Add</button>
      <span id="count">0</span>
    </main></body></html>`)
  const { document, flush, click, type } = env

  const input = document.getElementById("name")
  input.__marker = "input"
  input.value = "typed before the script"
  input.focus()

  const setAttributeCalls = []
  const originalSetAttribute = window.Element.prototype.setAttribute
  window.Element.prototype.setAttribute = function (name, value) {
    if (this.closest && this.closest("#app")) {
      setAttributeCalls.push([this.tagName, name, value])
    }
    return originalSetAttribute.call(this, name, value)
  }

  app({
    node: document.getElementById("app"),
    init: { name: "", clicks: 0 },
    view: (state) =>
      h("main", { id: "app", class: "page", "data-x": "1" }, [
        h("input", {
          id: "name",
          type: "text",
          class: "name-input",
          placeholder: "Name",
          value: state.name,
          oninput: (current, event) => ({ ...current, name: event.target.value }),
        }),
        h("p", { id: "echo" }, text(state.name)),
        h(
          "button",
          {
            id: "add",
            type: "button",
            onclick: (current) => ({ ...current, clicks: current.clicks + 1 }),
          },
          text("Add")
        ),
        h("span", { id: "count" }, text(String(state.clicks))),
      ]),
  })
  flush()
  window.Element.prototype.setAttribute = originalSetAttribute

  const hydratedInput = document.getElementById("name")
  assert.equal(hydratedInput.__marker, "input")
  assert.equal(hydratedInput.value, "typed before the script")
  assert.equal(document.activeElement, hydratedInput)
  assert.deepEqual(setAttributeCalls, [], "hydration should not rewrite matching attributes")

  type(hydratedInput, "typed after takeover")
  flush()
  assert.equal(document.getElementById("echo").textContent, "typed after takeover")
  assert.equal(document.getElementById("name").value, "typed after takeover")

  click(document.getElementById("add"))
  flush()
  assert.equal(document.getElementById("count").textContent, "1")
})

test("control swap: value, selection and focus move from input to textarea", async (t) => {
  needDom(t)
  if (!JSDOM) return
  const env = createEnv(`<!doctype html><html><body><main id="app"></main></body></html>`)
  const { document, flush, click, type } = env

  app({
    node: document.getElementById("app"),
    init: { multiline: false, draft: "state value" },
    view: (state) =>
      h("main", { id: "app" }, [
        state.multiline
          ? h("textarea", {
              id: "editor",
              value: state.draft,
              oninput: (current, event) => ({ ...current, draft: event.target.value }),
            })
          : h("input", {
              id: "editor",
              type: "text",
              value: state.draft,
              oninput: (current, event) => ({ ...current, draft: event.target.value }),
            }),
        h(
          "button",
          { id: "toggle", onclick: (current) => ({ ...current, multiline: !current.multiline }) },
          text("switch")
        ),
      ]),
  })
  flush()

  const editor = document.getElementById("editor")
  assert.equal(editor.tagName, "INPUT")
  editor.focus()
  editor.value = "live filled content"
  editor.setSelectionRange(3, 8)
  assert.equal(document.activeElement, editor)

  click(document.getElementById("toggle"))
  flush()

  const next = document.getElementById("editor")
  assert.equal(next.tagName, "TEXTAREA")
  assert.equal(next.value, "live filled content")
  assert.equal(document.activeElement, next)
  assert.equal(next.selectionStart, 3)
  assert.equal(next.selectionEnd, 8)

  type(next, "extended\nline")
  flush()
  assert.equal(document.getElementById("editor").value, "extended\nline")
})

test("same entry restart: old instance is taken over, clicks fire once and old work stops", async (t) => {
  needDom(t)
  if (!JSDOM) return
  const env = createEnv(`<!doctype html><html><body><main id="app"></main></body></html>`)
  const { document, flush, click, pump, frames } = env

  const cleanups = { 1: 0, 2: 0 }
  const fires = { 1: 0, 2: 0 }
  let clickCalls = 0

  const start = (generation) => {
    const subscriber = (dispatch) => {
      const timer = setInterval(() => {
        fires[generation] += 1
        dispatch((state) => ({ ...state, ticks: state.ticks + 1 }))
      }, 10)
      return () => {
        clearInterval(timer)
        cleanups[generation] += 1
      }
    }
    const subscription = [subscriber, { generation }]

    return app({
      node: document.getElementById("app"),
      init: { clicks: 0, ticks: 0, gen: generation },
      subscriptions: (state) => [state.gen === generation ? subscription : false],
      view: (state) =>
        h("main", { id: "app" }, [
          h(
            "button",
            {
              id: "boom",
              onclick: (current) => {
                clickCalls += 1
                return { ...current, clicks: current.clicks + 1 }
              },
            },
            text("boom")
          ),
          h("span", { id: "clicks" }, text(String(state.clicks))),
          h("span", { id: "ticks" }, text(String(state.ticks))),
          h("span", { id: "gen" }, text(String(state.gen))),
        ]),
    })
  }

  const firstDispatch = start(1)
  flush()
  await pump(35)
  assert.ok(Number(document.getElementById("ticks").textContent) >= 2)
  const firesBeforeTakeover = fires[1]

  firstDispatch((state) => ({ ...state, ticks: 999 }))
  assert.equal(frames.length, 1)

  const secondDispatch = start(2)
  assert.equal(frames.length, 1, "the old queued frame must be cancelled")
  flush()

  assert.equal(document.getElementById("gen").textContent, "2")
  assert.equal(document.getElementById("ticks").textContent, "0")
  assert.equal(cleanups[1], 1)

  await pump(40)
  assert.equal(fires[1], firesBeforeTakeover, "old subscription keeps firing")

  click(document.getElementById("boom"))
  flush()
  assert.equal(clickCalls, 1)
  assert.equal(document.getElementById("clicks").textContent, "1")
  assert.equal(document.getElementById("gen").textContent, "2")

  secondDispatch()
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(cleanups[2], 1)
  firstDispatch()
})

test("separate mounts stay independent and explicit teardown removes listeners", async (t) => {
  needDom(t)
  if (!JSDOM) return
  const env = createEnv(`<!doctype html><html><body>
    <main id="a"><button id="a-btn">a</button><span id="a-count">0</span></main>
    <main id="b"><button id="b-btn">b</button><span id="b-count">0</span></main>
  </body></html>`)
  const { document, flush, click } = env

  const mount = (id) =>
    app({
      node: document.getElementById(id),
      init: { count: 0 },
      view: (state) =>
        h("main", { id }, [
          h(
            "button",
            { id: `${id}-btn`, onclick: (current) => ({ ...current, count: current.count + 1 }) },
            text(id)
          ),
          h("span", { id: `${id}-count` }, text(String(state.count))),
        ]),
    })

  const dispatchA = mount("a")
  const dispatchB = mount("b")
  flush()

  click(document.getElementById("a-btn"))
  flush()
  click(document.getElementById("b-btn"))
  flush()
  assert.equal(document.getElementById("a-count").textContent, "1")
  assert.equal(document.getElementById("b-count").textContent, "1")

  dispatchA()
  click(document.getElementById("a-btn"))
  flush()
  click(document.getElementById("b-btn"))
  flush()
  assert.equal(document.getElementById("a-count").textContent, "1", "torn-down app ignores clicks")
  assert.equal(document.getElementById("b-count").textContent, "2", "other mount keeps working")

  dispatchB()
})

test("custom dispatch initializer still wraps every dispatch", async (t) => {
  needDom(t)
  if (!JSDOM) return
  const env = createEnv(`<!doctype html><html><body><main id="app"></main></body></html>`)
  const { document, flush } = env
  const seen = []

  const dispatch = app({
    node: document.getElementById("app"),
    init: 0,
    dispatch: (coreDispatch) => (action, payload) => {
      seen.push(action)
      return coreDispatch(action, payload)
    },
    view: (state) => h("main", { id: "app" }, text(String(state))),
  })
  flush()
  assert.equal(document.getElementById("app").textContent, "0")

  dispatch((state) => state + 1)
  flush()
  assert.equal(document.getElementById("app").textContent, "1")
  assert.ok(seen.includes(0))
  assert.equal(seen.length, 3)
  assert.equal(seen[0], 0)
  assert.equal(typeof seen[1], "function")
  assert.equal(seen[2], 1)
})
