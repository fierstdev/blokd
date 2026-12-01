# 05. Routing, Automatic Lazy Revival, and Error Boundaries

## 1. Browser-Native Routing (Zero `<Link>` Wrapper)

`src/router.ts` uses the native **Navigation API** (`window.navigation`), **`URLPattern`**, and **`document.startViewTransition()`**—automatically falling back to the History API in browsers that don't yet support Navigation API.

Just write standard HTML `<a href="/...">` tags:

```tsx
import { Router, useParams, type RouteDef } from '@fierst/blokd/router';

function Home() {
  return <h1>Home</h1>;
}

export function* Profile() {
  return () => {
    const { id } = useParams<{ id: string }>();
    return <h1>User #{id}</h1>;
  };
}

const routes: RouteDef[] = [
  { path: '/', component: Home },
  { path: '/users/:id', component: Profile },
];

export function App(props: { url?: string }) {
  return (
    <main>
      <nav>
        <a href="/">Home</a>
        <a href="/users/42">User #42</a>
      </nav>
      <Router routes={routes} url={props.url} fallback={() => <h1>404</h1>} />
    </main>
  );
}
```

With a mounted browser router, eligible same-origin links use client navigation and scroll to any URL `#hash` target (or `(0, 0)` on route changes). Both Navigation API and History API fallback skip client interception for `download` links, non-`_self` `target` links (`_blank`, `_parent`, `_top`, named frames), `data-blokd-reload`, modifier clicks (`metaKey`, `ctrlKey`, `shiftKey`, `altKey`, or non-primary mouse buttons), external origins, and same-document `#hash` anchors. Without JavaScript, a link makes an ordinary request to the server. Configure the server to handle each route and pass its request URL to the server-rendered router. Omit the controlled url prop when mounting a client router that should follow browser navigation.

Literal paths, named segments such as `/users/:id`, and wildcards work with the fallback matcher. Route parameters are decoded when possible. A malformed percent escape keeps the captured text available to the route.

---

## 2. Automatic Event-Delegated Lazy Revival

You never wrap components in `island()`, `$`, or `client:visible`. When `@fierst/blokd/vite` (`src/compiler.ts`) compiles a `.tsx` module:

- Every **exported stateful generator** (`export function* Counter`) is automatically stamped with `Counter.__blokdSrc = '/path/File.js#Counter'`.
- An exported stateless component can also own an island when the client needs to recreate an event handler or a child composition. Static HTML needs no activation.
- During SSR (`renderToString(view, { revive: true })` or `htmlResponse()`), Blokd automatically wraps the outermost stamped generator in `<blokd-island data-blokd-src="..." data-blokd-props="...">`.

On page load, the delegated listener from `@fierst/blokd/revive` runs:

1. Hovering (`pointerenter`) or focusing (`focusin`) inside an island preloads its ES module via `<link rel="modulepreload">` without waking the island.
2. Only `keydown`, `click`, `input`, `change`, and `submit` trigger delegated lazy activation (high-frequency pointer/scroll events are intentionally not queued). On the first matching event, Blokd claims the existing DOM, preserves typed input, and replays the interaction. A deferred native form submission runs browser validation and gives the component's submit handler the original submit button and the opportunity to cancel.
3. To wake a component before interaction, place `data-blokd-eager` on the emitted element that carries `data-blokd-src`.

---

### Production Manifest Resolution (`blokd-manifest.json`)

During `vp build`, `@fierst/blokd/vite` preserves exported generator chunks and emits `blokd-manifest.json` mapping source module paths to real content-hashed Rolldown chunks (e.g. `"/src/Counter.tsx": "/assets/Counter-Dk8x2a.js"`). Pass that manifest (or standard Vite `.vite/manifest.json`) to `renderToString()` or `renderDocument()`:

```tsx
import manifest from './dist/blokd-manifest.json' with { type: 'json' };
import { htmlResponse } from '@fierst/blokd/ssr';

return htmlResponse(<App />, { revive: true, manifest });
```

Serve the client build at its configured base URL. The Blokd manifest includes the loader and runtime chunks as well as component entries. Include each interactive component module in the client build. Keep island modules free of application startup side effects since the browser imports them on demand.

For a hand-built client or a standard Vite manifest without those entries, pass browser module URLs in `revivalUrl` and `runtimeUrl`, or provide an import map for `@fierst/blokd/revive` and `@fierst/blokd`. A failed activation dispatches a bubbling `blokd:revival-error` event with the error in `detail`; the next interaction attempts activation again. When installing the loader manually, call the function returned by `installRevival()` to remove its delegated listeners.

SSR route hooks read the nearest router's URL and parameters. Async components on Node can read context across an `await`. On runtimes without `AsyncLocalStorage`, capture context before the first `await` or use the route props. Components can register resource cleanup using `ctx.onCleanup()` on both server and client. Stream consumers can cancel the reader to signal pending generators through `ctx.signal`.

Async SSR awaits promises returned by registered cleanup callbacks. If cleanup fails, the render promise or active stream surfaces an `AggregateError`. Synchronous SSR logs late cleanup rejections, and a canceled stream logs cleanup failures after its reader has gone away.

Each client generator execution has its own `ctx.signal`. After a prop restart or unmount, that execution continues to see its aborted signal, including after an `await`. A cleanup registered on an already aborted context runs immediately. Client teardown reports cleanup failures to the console and continues disposing the component.

Island props support plain data, arrays, dates, query parameters, JSX templates, and exported child components. A named callback exported from a compiled client module travels as a module reference. A callback that closes over component locals is recreated by running its owning client component. Include those modules in the client build. Routed islands also restore their matched URL and parameters.

Only pass public data across an island boundary. A closure created exclusively in a server request handler has no browser implementation. SSR reports its prop path, as it does for cyclic input or unsupported class instances.

### In-Place HMR During `vp dev`

During development, `@fierst/blokd/vite` injects self-accepting `import.meta.hot` handlers (`__blokdHmrAccept`) into component modules so editing a `function*`, `function`, or `defineElement()` Web Component hot-swaps mounted instances in-place without reloading the page or resetting sibling state.

---

### Async & Out-of-Order Streaming SSR (`renderToStringAsync` & `renderToStream`)

When your tree contains `async function*` components:

- Use **`renderToStringAsync(view, opts)`** to await every async generator to completion and return a single resolved HTML string.
- Use **`renderToStream(view, opts)`** / **`streamResponse(view, opts)`** for instant TTFB: Blokd streams the initial HTML shell with each `async function*`'s first yielded loading skeleton immediately, then flushes self-cleaning `<template>` + `<script>` swap chunks out-of-order as each async component resolves:

```tsx
import manifest from './dist/blokd-manifest.json' with { type: 'json' };
import { streamResponse } from '@fierst/blokd/ssr';

export default {
  fetch(req: Request) {
    const url = new URL(req.url);
    return streamResponse(<App url={url.pathname + url.search} />, {
      title: 'Streaming Blokd',
      revive: true,
      manifest,
    });
  },
};
```

For a nonce-based Content Security Policy, pass the response's nonce as `nonce` in the document options and include the matching nonce in the response's `script-src` header. Blokd applies it to its import map, module bootstrap, and deferred streaming swap scripts. The application supplies the policy header and generates a fresh nonce for each response.

### Automatic Zero-JS Static Documents (`revive: 'auto'`)

Pass `revive: 'auto'` to `renderDocument()`, `htmlResponse()`, `renderToStream()`, or `streamResponse()` when rendering mixed static and interactive pages. Blokd enables `<blokd-island>` markers for any exported stateful component that renders, and **completely omits the `<script type="module">` bootstrap** whenever the rendered body contains zero interactive islands—delivering pure 0-KB JS HTML for content pages automatically:

```tsx
return htmlResponse(<MarketingPage />, {
  title: 'Pricing',
  revive: 'auto', // Emits 0 <script> tags if no interactive islands rendered!
  manifest,
});
```

### Nested Route Boundaries (`__blokdBoundary`) & State Receipts

Meta-frameworks and custom nested routers can mark layout slot components with `(Outlet as any).__blokdBoundary = true`:

- **Independent Child Islands:** SSR resets `_inIsland = false` inside the boundary so child pages rendered inside a stateful layout island emit their own independent `<blokd-island>` tags and avoid serializing server-rendered `children` props onto the parent layout.
- **Outer-to-Inner Context Inheritance:** On interaction, `installRevival()` activates ancestor islands from outermost to innermost and forwards `provide()` context across revived island boundaries automatically.
- **Deduplicated State Receipts (`ReceiptCollector`):** Pass a custom `receipts` collector in `SSROptions` / `DocumentOptions` (paired with `_setReceiptResolver()` on the client) to deduplicate `STEP` checkpoint payloads into `<script type="application/json">` tables referenced by `data-blokd-rid`.

> **Building a full-stack app?** Check out **`@fierst/c7t` ("Construct")**, the full-stack meta-framework built on Blokd, Hono, and Vite+ with `server()` RPCs, nested file-system layouts, hybrid SSG prerendering, sessions, and edge/Node/Vercel/Bun adapters.

---

## 3. Recovering Closed Generators with `<ErrorBoundary>`

In JavaScript, an uncaught error permanently closes a generator (`done: true`). Wrap subtrees in `<ErrorBoundary>` so calling `reset()` mounts a brand-new generator instance cleanly. On the server, `<ErrorBoundary>` also catches `async function*` rejections during `renderToStringAsync` and out-of-order `renderToStream` swaps (both before and after the initial shell flush), invoking `onError(err)` and emitting a fallback replacement without crashing the HTTP stream:

```tsx
import { ErrorBoundary } from '@fierst/blokd';

export function SafePanel({ children }: { children?: any }) {
  return (
    <ErrorBoundary
      fallback={(err, reset) => (
        <div role="alert">
          <p>Error: {String((err as Error)?.message ?? err)}</p>
          <button onClick={reset}>Retry</button>
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
```
