var isArray = Array.isArray

var runEffect = (fx, dispatch) =>
  fx && fx !== true && (fx[0] || fx)(dispatch, fx[1])

export var dispatchAction = (state, action, payload, update, dispatch) => {
  if (typeof action === "function") {
    return dispatch(action(state, payload))
  }

  if (isArray(action)) {
    if (typeof action[0] === "function") {
      return dispatch(action[0], action[1])
    }

    update(action[0])
    return action.slice(1).map((fx) => runEffect(fx, dispatch))
  }

  return update(action)
}
