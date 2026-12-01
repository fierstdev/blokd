# Changelog

All notable changes to **Blokd** are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.4.0] - 2026-12-01

- **Runtime Ownership & Strict Lifecycle (`BLK-001`):** Hardened signal subscription/disposal, nested effect cleanup, and generator frame ownership.
- **JSX & Compiler Correctness (`BLK-002`):** Verified Vite JSX transform source fidelity, dynamic slot patching, and event/attribute semantics.
- **Async Streaming, ErrorBoundary & Suspense (`BLK-003`):** Added streaming `<ErrorBoundary>` SSR rejection recovery and cancellation handling.
- **SSR `claim()` & Lazy Revival (`BLK-004`):** Hardened `data-blokd-revive`, single-event first-click revival, and `blokd:revival-error` diagnostics.
- **Web Components, Forms & Router (`BLK-005`):** Added Shadow DOM `@scope` `CSSScopeRule` styling support, `<form>` reset/Control binding fixes, and `data-blokd-reload` native navigation escape hatch.
- **CLI & Handbook (`BLK-006`):** Added `--version` and `--force` flags to `bin/create.mjs` and updated `llms.txt` + API docs.

## [1.3.0] - 2026-11-30

- **Live Render Closure Shorthand (`return () => <JSX />`) & Live `props` Proxy:** `function`, `function*`, and `async function*` components can now `return (props) => <JSX />` directly for single-view reactive state without `for (props of ctx)` boilerplate. `mountComponent()` wraps the initial `props` object in a lightweight read-through `Proxy` so `props.x` inside returned closures always reads the latest parent props across updates. Exported plain functions returning closures are automatically promoted to revivable SSR islands.
- **Interactive Async Context Loop (`for await (props of ctx)`):** `Ctx<P>` now implements `[Symbol.asyncIterator]()`, allowing `async function*` components to suspend cleanly between interactive renders on the client while exiting automatically after the initial resolved pass during SSR.
- **Algebraic `STEP` Checkpoints & State Receipts (`STEP`, `ReceiptCollector`):** Synchronous `function*` components can delegate via `yield*` to `STEP` (`Symbol.for('blokd.step')`) descriptors (`{ id, args?, run }`). `renderToStringAsync()` and `renderToStream()` await `run()` (with optional `ReceiptCollector.memoize()`), record deterministic receipts (`data-blokd-receipt` or deduplicated `data-blokd-rid`), and replay them synchronously in **0 microtasks** during client `claim()`—warning in development (`import.meta.hot`) if step IDs diverge from SSR order.
- **Zero-JS `revive: 'auto'` & Nested Route Boundaries (`__blokdBoundary`):** `DocumentOptions.revive` now accepts `'auto'` to omit the client `<script type="module">` bootstrap automatically when zero `<blokd-island>` elements render. Route outlet components marked with `__blokdBoundary = true` isolate child islands from parent layout prop serialization, while `installRevival()` activates ancestor islands outer-to-inner and preserves tree-scoped `provide()` context across revived island boundaries.
- **Adapter Hooks (`_setReceiptResolver`, `_setStepCacheResolver`, `_getActiveOwner`):** Low-level primitives powering `@fierst/c7t` ("Construct") State Receipts, static SSG `__c7t.json` sidecar navigation, and auto-refreshing streaming generators with zero HTTP or Node dependencies in `@fierst/blokd`.

## [1.2.3] - 2026-11-27

- Ship the guides, Astro integration walkthrough, API reference and standalone `llms.txt` handbook with the package. The playground build also serves the handbook at `/llms.txt`.

## [1.2.2] - 2026-11-27

- Preserve the generated project name in the starter README heading.

## [1.2.1] - 2026-11-27

- New projects include a first-edit walkthrough, an interactive counter, links to lessons and guides, and a project README. The optional Blokd UI command adds code-owned components, and the starter loads installed theme tokens with the initial stylesheet.

## [1.2.0] - 2026-11-27

When upgrading, check two-way bindings and native JSX handler names against the stricter diagnostics. Async components now restart when a function prop changes identity. Define callbacks before the parent generator's render loop when an unrelated update should preserve a pending request.

- Preserve grouped JSX expressions and module-like text in playground previews. Support default-exported lesson components and diagnose unavailable imports.
- Route binding setter failures through the owning error boundary. Infer native event types for `on:*` handlers and SVG listeners.

- Add `ctx.afterRender(callback)` for one-time DOM work after a component mounts, updates, or claims its server HTML. The playground uses it to open dialogs, restore focus, and mount live previews.
- Refresh the learning editor's Compiled Slots tab as you type and show compiler diagnostics in the tab. Recover from mismatched server slot markers without duplicating text.

- Detach spread form bindings without clearing the field. Restart async generators when a function prop changes and preserve stable event callbacks across parent renders.
- Await registered cleanup during async SSR and report late failures during synchronous rendering or stream cancellation.
- Identify missing DOM paths during development claims and add an interactive generator execution trace to lesson 7.

- Report invalid two-way bindings at their JSX location in Vite and the learning editor. Support direct const signal bindings.
- Route thrown and rejected DOM event handlers to their component error boundary. Ignore late event completions after disposal.
- Infer DOM element types for JSX event targets and refs, validate native event names and bindings, and demonstrate delegated confirmation, cancellation, and retry in the playground showcase.

## [1.1.0] - 2026-11-27

- Preserve local bindings and public export aliases during slot compilation and revival. Match form attribute precedence across client mounts and SSR, preserve native submission through lazy activation, and wake keyboard-driven islands on the first keydown.
- Isolate cancellation and cleanup per client generator execution. Handle malformed route parameters and literal dots in fallback routes. Support a per-response CSP nonce for framework-generated document and stream scripts.

- The Vite and Astro integrations use Oxc to parse JSX and TSX by default. Exported arrow components and callbacks with nested default arguments receive revival metadata. Opening-tag comments remain supported, and source maps track copied JavaScript, multiline expressions, and generated binding accessors back to the original module.

## [1.0.0] - 2026-11-26

- Preserve JSX children, nested client components, and exported callbacks during island revival. Recreate captured callbacks in the owning client component and dispose mounted islands when they leave the document.

- Isolate SSR route hooks per tree and run component cleanup on completion, failure, and canceled streams.
- Preserve nested slot boundaries and literal text across sync, async, and streaming SSR. Tagged HTML templates now render on servers without a DOM.
- Emit browser-resolvable revival entries in the production manifest. Support explicit loader URLs, coalesce concurrent activations, and retry after a failed claim.
- Validate spread attribute names and encode language and inline configuration in the document serializer.
- Limit compiler export detection to code tokens. Verify the packed starter, SSR revival, and Astro integration in Chromium before publishing.

## [1.0.0-alpha.1] - 2026-11-24

Initial public alpha release of **Blokd** — a browser-native, zero-VDOM web framework built on Vite+ (`vp`).

### Added

- **Generator Component Runtime (`@fierst/blokd`):**
  - Stateful `function*` components with plain `let` local state, fresh `const` derivations, `for (props of ctx)` prop loop, and deterministic `try / finally` teardown.
  - Native `yield*` sub-generator UI flows with typed return values and automatic teardown propagation.
  - `async function*` components with automatic `ctx.signal` (`AbortSignal`) cancellation, prop-change restarts, and stale-run (`asyncRunId`) immunity.
  - Stateless `function` components with zero generator allocation and 0 B client JS in SSR.
  - Minimal pub-sub `signal()` for shared cross-component state and tree-scoped Context (`createContext`, `provide`, `useContext`, `<Provider>`) for SSR-safe isolation.
  - `<ErrorBoundary>` with epoch-keyed generator recovery on `reset()` and SSR fallback rendering.
  - Unified Web Components via `defineElement()` with typed attribute coercion (`string`, `number`, `boolean`, `json`), JS property sync, Shadow DOM `adoptedStyleSheets`, and HMR hot-updates.
  - Native styling helpers `scope` (CSS `@scope`) and `css` (`CSSStyleSheet`), plus runtime `html` tagged templates for zero-build mode.
  - Prefix/suffix + $O(n \log n)$ Longest Increasing Subsequence (LIS) keyed `.map()` reconciliation.
  - Context-aware `<template>` parsing for bare table tags (`<tr>`, `<td>`, `<option>`) and SVG child elements (`<circle>`, `<path>`, etc.).
- **JSX-to-Slot Compiler & Vite+ Plugin (`@fierst/blokd/vite`):**
  - Delegates 100% of TypeScript 7.x stripping to Rust Oxc (`oxc: { jsx: 'preserve' }`).
  - Hoists static HTML into `_tpl()` and emits flat `_slot()` / `_comp()` calls with `{...spread}`, `{/* comments */}`, `bind:*` two-way bindings, style objects, `aria-*` booleans, and V3 VLQ source maps.
  - Automatic `__blokdSrc` stamping on exported generators (zero manual `island()` or `$` syntax).
  - Dev-mode in-place HMR (`__blokdHmrAccept`) and production `blokd-manifest.json` hashed chunk emission.
- **Universal SSR & Automatic Lazy Revival (`@fierst/blokd/ssr`, `@fierst/blokd/revive`):**
  - `renderToString()`, `renderToStringAsync()`, `renderDocument()`, `htmlResponse()`, and out-of-order streaming `renderToStream()` / `streamResponse()`.
  - Full SSR attribute merging for `class:*`, `style:*`, `var:*`, `style` objects, and `{...spread}`.
  - Range-anchored in-place `claim()` preserving existing DOM nodes and pre-revival `<input>` values, plus ~520 B `installRevival()` loader with `pointerenter`/`focusin` preloading and `data-blokd-eager` opt-in.
- **Browser-Native Router (`@fierst/blokd/router`):**
  - Built on native Navigation API (`window.navigation`), `URLPattern`, and `document.startViewTransition()` with graceful History API fallback—standard `<a href>` tags work with zero `<Link>` wrapper.
- **First-Class Astro Integration (`@fierst/blokd/astro`):**
  - Zero-dependency Astro server & client renderers supporting `client:load`, `client:idle`, `client:visible`, `client:media`, `client:only="blokd"`, default & named `<astro-slot>`s, `astro:unmount` View Transition cleanup, and multi-framework `include`/`exclude` filters.
- **Scaffolder, Interactive Studio, & AI Reference:**
  - Zero-dependency project scaffolder (`vp dlx @fierst/blokd my-app` / `create-blokd`).
  - Multi-page `blokd.dev` playground with 6-chapter Svelte-style interactive `/learn` studio.
  - Root `llms.txt` reference for AI coding assistants.
  - Dual Vitest suite (Node unit tests + real-Chromium Playwright Browser Mode tests).
