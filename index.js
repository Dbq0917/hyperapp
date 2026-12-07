import { dispatchAction } from "./dispatch.js"
import { patch } from "./patch.js"
import { patchSubs } from "./subscriptions.js"
import { recycleNode } from "./vnode.js"

export { memo, text, h } from "./vnode.js"

var EMPTY_OBJ = {}
var id = (a) => a

export var app = ({
  node,
  view,
  subscriptions,
  dispatch = id,
  init = EMPTY_OBJ,
}) => {
  var vdom = node && recycleNode(node)
  var subs = []
  var state
  var busy

  var update = (newState) => {
    if (state !== newState) {
      if ((state = newState) == null) dispatch = subscriptions = render = id
      if (subscriptions) subs = patchSubs(subs, subscriptions(state), dispatch)
      if (view && !busy) requestAnimationFrame(render, (busy = true))
    }
  }

  var render = () =>
    (node = patch(
      node.parentNode,
      node,
      vdom,
      (vdom = view(state)),
      listener,
      (busy = false)
    ))

  var listener = function (event) {
    dispatch(this.events[event.type], event)
  }

  var baseDispatch = (action, payload) =>
    dispatchAction(state, action, payload, update, dispatch)

  return (
    (dispatch = dispatch(baseDispatch))(init),
    dispatch
  )
}
