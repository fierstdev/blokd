# 01. Getting Started with Blokd (Vite+)

Blokd pairs a browser-native generator runtime with Vite+ for development, testing, type checking and production builds. Use Node 20.19 or later for the package. The repository uses the version listed in `.node-version`.

---

## 1. Create and run an app

Use Node.js 20.19 or later. The starter declares Vite+ as a development dependency. Installing the app’s dependencies gives its npm scripts access to the project’s own version of Vite+.

```sh
npx blokd my-app --install
cd my-app
npm run dev
```

Open the local URL printed by the dev server. Edit `src/main.tsx`, then try the counter in `src/counter.tsx`. Run `npm run build` to write a production build to `dist/`, and `npm run preview` to serve that build locally.

The optional `--install` flag (short form `-i`) runs `npm install` inside the new app. Omit it to scaffold only. If installation fails, run `npm install` in the generated directory to retry. Run `npx blokd --help` for scaffold options. With no directory argument, the launcher creates `my-blokd-app`. Use an empty directory unless you intend to overwrite matching starter files with `--force`.

## 2. Add a UI component

From the new app’s directory, run:

```sh
npx blokd-ui add button
npm install @lucide/icons
```

Import `Button` from `./ui/button` in `src/main.tsx`. The installer copies the source and its theme and icon helpers into `src/ui`. Run `npx blokd-ui list` to browse other components.

---

## 3. Run the Framework Playground & Tests

From the `blokd` repository root:

```bash
vp install      # Install repository dependencies
vp dev          # Launches the interactive playground at http://localhost:5173/
vp dlx playwright install chromium  # One-time setup for Browser Mode tests
vp test         # Runs both Node unit tests and real-Chromium Browser Mode tests
vp check        # Runs Oxfmt + Oxlint + TypeScript 7 type checking in one pass
vp pack         # Builds publishable ESM + .d.ts bundles into dist/
```

---

## 4. Use Blokd in Any Vite+ App

Install `@fierst/blokd` in the app (for example, `npm install @fierst/blokd`). Add `blokd()` from `@fierst/blokd/vite` to your `vite.config.ts`:

```ts
import { defineConfig } from 'vite-plus';
import blokd from '@fierst/blokd/vite';

export default defineConfig({
  plugins: [blokd()],
});
```

Set `"jsx": "react-jsx"` and `"jsxImportSource": "@fierst/blokd"` in `tsconfig.json`, and write standard `.tsx` components using either `return () => <JSX />` (concise single-view shorthand) or `for (props of ctx) { yield <JSX />; }` (multi-step render loops):

```tsx
import { render } from '@fierst/blokd';

export function* Counter(props: { label?: string }) {
  let count = 0;

  return () => (
    <button onClick={() => count++}>
      {props.label ?? 'Clicks'}: {count}
    </button>
  );
}

render(<Counter label="Score" />, document.getElementById('app')!);
```

> **Linting tip:** If you use the `return () => <JSX />` closure shorthand inside `function*`, add `rules: { 'require-yield': 'off' }` to the `lint` section of `vite.config.ts` (pre-configured automatically in the Blokd starter).

The Vite plugin parses JSX and TSX with **Oxc** before Vite strips TypeScript. Blokd lowers JSX into hoisted template slots, maps expressions back to their original positions, and stamps exported generator components for lazy revival. The Astro integration uses the same compiler.

---

## 5. Universal Edge & Streaming SSR (`workerd` or Any Fetch Server)

Use a TSX server entry in any Fetch-based host (Cloudflare Workers, Bun, Deno, or Node). Build and serve the client assets first, then import that build's manifest in your server bundle:

```tsx
import manifest from '../dist/blokd-manifest.json' with { type: 'json' };
import { streamResponse } from '@fierst/blokd/ssr';
import { App } from './app.tsx';

export default {
  fetch(req: Request) {
    const url = new URL(req.url);
    return streamResponse(<App url={url.pathname + url.search} />, {
      title: 'My App',
      // 'auto' emits the lazy-revival <script> ONLY if at least one <blokd-island> rendered!
      revive: 'auto',
      manifest,
    });
  },
};
```

Use `htmlResponse()` for synchronous trees, `renderToStringAsync()` for buffered async fragments, and `streamResponse()` for out-of-order streaming HTML with `async function*` loading skeletons. For a full-stack meta-framework with file-system nested layouts, `server()` RPCs, SSG sidecars, sessions, and production adapters, see **`@fierst/c7t` ("Construct")**.

For a split client/server build, keep browser-safe components in shared modules. Import the island modules from the client entry (a side-effect import such as `import './Counter.tsx'` lets the plugin discover its exports). Run `vp build` for the client, then `vp build --ssr src/server.tsx --outDir dist-server` for a server entry at that path. Resolve the manifest import relative to the entry file, for example `../dist/blokd-manifest.json` from `src/server.tsx`. Serve the contents of `dist/` at the configured public base. Route document requests to your Fetch handler and asset requests to the client files. The handler above is a Fetch-host module, so a Node HTTP server needs its own Request/Response adapter.
