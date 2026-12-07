import * as hyperapp from "../index.js"
import { h, text, app, memo } from "../index.js"
import { t, deepEqual } from "twist"

class FakeStyle {
  setProperty(key, value) {
    this[key] = value
  }
}

class FakeNode {
  constructor(ownerDocument, nodeType, nodeName, nodeValue = "") {
    this.ownerDocument = ownerDocument
    this.nodeType = nodeType
    this.nodeName = nodeType === 3 ? "#text" : nodeName.toUpperCase()
    this.nodeValue = nodeValue
    this.childNodes = []
    this.parentNode = null
    this.attributes = {}
    this.listeners = {}
    this.events = {}
    this.style = new FakeStyle()
    this.value = ""
    this.checked = false
    this.selected = false
  }

  appendChild(node) {
    return this.insertBefore(node, null)
  }

  insertBefore(node, reference) {
    if (node.parentNode) node.parentNode.removeChild(node)

    const index = reference ? this.childNodes.indexOf(reference) : -1

    if (index < 0) {
      this.childNodes.push(node)
    } else {
      this.childNodes.splice(index, 0, node)
    }

    node.parentNode = this
    return node
  }

  removeChild(node) {
    const index = this.childNodes.indexOf(node)

    if (index >= 0) {
      this.childNodes.splice(index, 1)
      node.parentNode = null
    }

    return node
  }

  setAttribute(key, value) {
    this.attributes[key] = String(value)
  }

  removeAttribute(key) {
    delete this.attributes[key]
  }

  addEventListener(type, listener) {
    (this.listeners[type] || (this.listeners[type] = [])).push(listener)
  }

  removeEventListener(type, listener) {
    this.listeners[type] = (this.listeners[type] || []).filter(
      (entry) => entry !== listener
    )
  }

  dispatchEvent(event) {
    for (const listener of this.listeners[event.type] || []) {
      listener.call(this, event)
    }
    return true
  }

  focus() {
    this.ownerDocument.activeElement = this
  }

  blur() {
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = null
    }
  }
}

const createDocument = () => {
  const document = {
    activeElement: null,
    createElement: (tagName) => new FakeNode(document, 1, tagName),
    createElementNS: (_, tagName) => new FakeNode(document, 1, tagName),
    createTextNode: (value) => new FakeNode(document, 3, "#text", value),
  }

  return document
}

const withDom = (run) => {
  const document = createDocument()
  const previousDocument = globalThis.document
  const previousRequestAnimationFrame = globalThis.requestAnimationFrame

  globalThis.document = document
  globalThis.requestAnimationFrame = (callback) => {
    callback()
    return 1
  }

  try {
    return run(document)
  } finally {
    if (previousDocument === undefined) {
      delete globalThis.document
    } else {
      globalThis.document = previousDocument
    }

    if (previousRequestAnimationFrame === undefined) {
      delete globalThis.requestAnimationFrame
    } else {
      globalThis.requestAnimationFrame = previousRequestAnimationFrame
    }
  }
}

const textOf = (node) => node.childNodes[0].nodeValue

const keyedPatching = () =>
  withDom((document) => {
    const parent = document.createElement("div")
    const mount = document.createElement("div")
    parent.appendChild(mount)

    const dispatch = app({
      init: {
        items: [
          { id: "a", value: "alpha" },
          { id: "b", value: "beta" },
        ],
      },
      view: (state) =>
        h(
          "div",
          {},
          state.items.map((item) =>
            h("input", { key: item.id, value: item.value }, [])
          )
        ),
      node: mount,
    })

    const first = mount.childNodes[0]
    const second = mount.childNodes[1]

    first.focus()

    dispatch((state) => ({
      ...state,
      items: [state.items[1], state.items[0]],
    }))

    dispatch((state) => ({
      ...state,
      items: state.items.map((item) => ({
        ...item,
        value: item.value + "!",
      })),
    }))

    return {
      firstReused: mount.childNodes[1] === first,
      secondReused: mount.childNodes[0] === second,
      focusPreserved: document.activeElement === first,
      firstValue: first.value,
      secondValue: second.value,
    }
  })

const subscriptionLifecycle = () => {
  let starts = 0
  let stops = 0

  const subscriber = () => {
    starts++
    return () => {
      stops++
    }
  }

  const dispatch = app({
    init: { active: true, step: 0 },
    subscriptions: (state) => [
      state.active && [subscriber, { step: state.step }],
    ],
  })

  const snapshot = () => ({ starts, stops })

  const result = [snapshot()]

  dispatch((state) => ({ ...state, active: false }))
  result.push(snapshot())

  dispatch((state) => ({ ...state, active: true }))
  result.push(snapshot())

  dispatch((state) => ({ ...state, step: 1 }))
  result.push(snapshot())

  dispatch((state) => ({ ...state, step: 1 }))
  result.push(snapshot())

  dispatch()
  result.push(snapshot())

  return result
}

const dispatchFlow = () => {
  const states = []
  const effects = []
  let calls = 0

  const effect = (_, payload) => effects.push(payload)
  const middleware = (dispatch) => (action, payload) => {
    calls++
    return dispatch(action, payload)
  }

  const dispatch = app({
    init: { count: 0 },
    dispatch: middleware,
    subscriptions: (state) => {
      states.push(state.count)
      return []
    },
  })

  const Increment = (state, amount) => [
    { ...state, count: state.count + amount },
    [effect, "effect"],
  ]

  dispatch([Increment, 2])
  dispatch((state) => [Increment, 3])

  return { states, effects, calls }
}

const multipleRoots = () =>
  withDom((document) => {
    const parent = document.createElement("div")
    const rootA = document.createElement("div")
    const rootB = document.createElement("div")

    parent.appendChild(rootA)
    parent.appendChild(rootB)

    const increment = (state) => ({ ...state, count: state.count + 1 })
    const view = (label) => (state) =>
      h(
        "div",
        {},
        h("button", { onclick: increment }, text(`${label}:${state.count}`))
      )

    const dispatchA = app({ init: { count: 0 }, view: view("A"), node: rootA })
    const dispatchB = app({ init: { count: 0 }, view: view("B"), node: rootB })

    const buttonA = rootA.childNodes[0]
    const buttonB = rootB.childNodes[0]

    buttonA.dispatchEvent({ type: "click" })
    const afterA = [textOf(buttonA), textOf(buttonB)]

    buttonB.dispatchEvent({ type: "click" })
    const afterB = [textOf(buttonA), textOf(buttonB)]

    dispatchA(increment)
    const afterExternalDispatch = [textOf(buttonA), textOf(buttonB)]

    return { afterA, afterB, afterExternalDispatch }
  })

export default [
  t("hyperapp", [
    t("public exports", [
      deepEqual(Object.keys(hyperapp).sort(), ["app", "h", "memo", "text"]),
    ]),
    t("hyperscript function", [
      t("create virtual nodes", [
        deepEqual(h("zord", { foo: true }, []), {
          children: [],
          key: undefined,
          node: undefined,
          props: {
            foo: true,
          },
          type: undefined,
          tag: "zord",
        }),
      ]),
    ]),
    t("text function", [
      deepEqual(text("hyper"), {
        children: [],
        key: undefined,
        node: undefined,
        props: {},
        type: 3,
        tag: "hyper",
      }),
    ]),
    t("memo function", [
      deepEqual(memo("view", { foo: 1 }), {
        tag: "view",
        memo: {
          foo: 1,
        },
      }),
    ]),
    t("keyed patching", [
      deepEqual(keyedPatching(), {
        firstReused: true,
        secondReused: true,
        focusPreserved: true,
        firstValue: "alpha!",
        secondValue: "beta!",
      }),
    ]),
    t("subscription lifecycle", [
      deepEqual(subscriptionLifecycle(), [
        { starts: 1, stops: 0 },
        { starts: 1, stops: 1 },
        { starts: 2, stops: 1 },
        { starts: 3, stops: 2 },
        { starts: 3, stops: 2 },
        { starts: 3, stops: 3 },
      ]),
    ]),
    t("dispatch flow", [
      deepEqual(dispatchFlow(), {
        states: [0, 2, 5],
        effects: ["effect", "effect"],
        calls: 8,
      }),
    ]),
    t("multiple roots", [
      deepEqual(multipleRoots(), {
        afterA: ["A:1", "B:0"],
        afterB: ["A:1", "B:1"],
        afterExternalDispatch: ["A:2", "B:1"],
      }),
    ]),
  ]),
]
