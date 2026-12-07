# Internal Modules

The source is split into small modules with a one-way dependency direction.
No module imports `index.js` or reaches back into a higher-level module.

```text
constants
├── vnode
│   ├── dom
│   └── patch -> dom
├── patch
├── subscriptions
└── dispatch

index -> dispatch, patch, subscriptions, vnode
```

- `constants.js` contains the shared numeric and namespace constants.
- `vnode.js` creates and resolves VNodes (`h`, `text`, `memo`, `maybeVNode`, `recycleNode`).
- `dom.js` owns property writes and DOM node creation. Add new property rules in `patchProperty`.
- `patch.js` owns the VDOM diff and keyed reconciliation.
- `subscriptions.js` owns subscription comparison, cleanup, and restart.
- `dispatch.js` resolves actions and effects without owning state.
- `index.js` owns each app's state, subscriptions, render scheduling, and event routing.

Application state stays inside the `app()` closure. Modules exchange values and
callbacks, never shared mutable app state. `index.js` remains the only public
entry point and exports exactly `app`, `h`, `text`, and `memo`.
