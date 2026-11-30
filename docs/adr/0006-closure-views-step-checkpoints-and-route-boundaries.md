# ADR-0006: Live Closure Views, `STEP` Algebraic Checkpoints, and Route Outlet Boundaries

- **Status:** Accepted
- **Date:** 2026-11-29
- **Deciders:** Blokd Core

## Context

While designing full-stack SSR/SSG meta-frameworks (`@fierst/c7t`) and rich multi-layout applications on top of Blokd, four core runtime needs emerged that belong cleanly inside the zero-dependency `@fierst/blokd` kernel without violating [ADR-0002](./0002-vite-plus-toolchain-and-unopinionated-core.md) (no HTTP, RPC, or Node-only assumptions in core):

1. **Ergonomic Single-View Reactive Components:** Many stateful components (`function*` and `async function*`) perform one-time setup or initial data loading and then render a single reactive JSX tree for the remainder of their lifetime. Writing `for (props of ctx) { yield (<JSX />); }` is ideal when branching across multiple yields, but returning a live view closure (`return () => (<JSX />)`) eliminates loop indentation for single-view components—provided `props.x` inside that closure never goes stale when a parent updates props.
2. **Interactive `async function*` Lifecycles:** Previously, an `async function*` yielded a finite loading-to-resolved sequence and closed. Interactive async workflows (such as streaming AI chats or paginated async editors) need an ergonomic way to stay alive across subsequent user events, `signal()` updates, and prop changes without busy-looping.
3. **Zero-Tick Deterministic Step Revival (`STEP`):** When a synchronous `function*` delegates via `yield*` to an isomorphic data step (such as a server query during SSR or a prerendered SSG sidecar), SSR must await the step and record a receipt, while client `claim()` must replay the recorded result **synchronously in 0 microtasks** so the generator reaches its interactive loop on the exact tick the user clicks—falling back seamlessly to async execution when mounted fresh on the client.
4. **Nested Layout Islands & Zero-JS Static Pages:** Wrapping a persistent layout island around a dynamic route `<Outlet>` previously caused child pages inside the outlet to be treated as part of the outer island's static prop tree (`_inIsland = true`), breaking independent child island revival and attempting to serialize server-rendered `children` props. Additionally, hybrid SSR/SSG documents needed `revive: 'auto'` to omit the client loader entirely when zero interactive islands rendered.

## Decision

1. **Live Render Closure Returns (`return () => <JSX />`) + Read-Through `props` Proxy:**
   - `function`, `function*`, and `async function*` components may `return (currentProps) => <JSX />`.
   - `mountComponent()` passes a lightweight read-through `Proxy` as the initial `props` argument whose `get`/`has`/`ownKeys` traps always read the component's latest `currentProps`. Closures capturing `props.title` directly (`return () => <h1>{props.title}</h1>`) automatically read fresh parent props on every re-render without manual `for (props of ctx)` reassignment.
   - Exported plain `function` components returning a closure are stamped with `__blokdOwnerSrc` and automatically promoted to revivable islands on SSR (`typeof res === 'function'`).
2. **Interactive Async Context Iteration (`for await (props of ctx)`):**
   - `Ctx<P>` implements `[Symbol.asyncIterator]()`. Entering `for await (props of ctx)` transitions an `async function*` from eager sequential stepping into reactive wake-on-demand mode: each iteration suspends until an event handler, `signal()` notification, `ctx.refresh()`, prop update, or `ctx.signal` abort wakes it. During SSR, the iterator exits cleanly after the initial resolved pass so `renderToStringAsync()` and `renderToStream()` never hang.
3. **Algebraic `STEP` Checkpoint Protocol (`Symbol.for('blokd.step')`):**
   - Yielding `{ [STEP]: { id, args?, run } }` inside `function*` acts as an algebraic effect checkpoint:
     - **SSR (`renderToStringAsync` / `renderToStream`):** Awaits `desc.run()` (with optional `ReceiptCollector.memoize(id, args, run)`), resumes the generator via `gen.next(value)` or `gen.throw(error)`, and attaches `data-blokd-receipt` (or `data-blokd-rid` via `ReceiptCollector`) to the `<blokd-island>`.
     - **Client Revival (`claim()`):** Reads recorded step results synchronously in 0 microtasks, warning in dev mode (`import.meta.hot`) if replayed step IDs diverge from SSR order.
     - **Static Sidecar Cache (`_setStepCacheResolver`):** Allows client routers to supply preloaded SSG sidecar step results synchronously during SPA navigation.
     - **Live Client Mount:** Suspends synchronously until `desc.run()` settles, then resumes the generator and patches the DOM.
4. **Route Outlet Boundaries (`__blokdBoundary`), Ancestor Context Inheritance, & `revive: 'auto'`:**
   - Components marked with `(Outlet as any).__blokdBoundary = true` reset `_inIsland = false` for their children during SSR and omit `children` when serializing ancestor island props (`encodeIslandValue`), enabling nested route pages inside stateful layouts to own independent islands and swap cleanly on navigation.
   - `installRevival()` activates ancestor islands outer-to-inner and attaches `__blokdCtx` to claimed island roots so inner islands inherit `provide()` context from revived parent layouts.
   - `DocumentOptions.revive` accepts `'auto'`, emitting `<script type="module">` bootstrap tags if and only if at least one `<blokd-island>` rendered in the document body.

## Consequences

### Positive

- **Zero-Wrapper Ergonomics:** Developers can choose freely between multi-yield state machines (`for (props of ctx) { yield ... }`) and concise reactive closures (`return () => ...`) with zero stale-prop bugs.
- **0-Tick Resumability for Full-Stack Data:** `@fierst/c7t` builds `yield* query()` and `yield* all([...])` directly on `STEP` without adding a single byte of RPC or HTTP code to `@fierst/blokd`.
- **True 0-KB JS Static Pages:** Pure content pages rendered with `revive: 'auto'` ship zero `<script>` tags while interactive sibling pages lazily revive on first interaction.
