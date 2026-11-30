# Using Blokd in an Astro project

Install `@fierst/blokd` in the Astro app and register its integration in `astro.config.mjs`. The integration installs the Blokd Vite transform and registers the server and browser renderers.

```js
import { defineConfig } from 'astro/config';
import blokd from '@fierst/blokd/astro';

export default defineConfig({
  integrations: [blokd({ include: ['**/*.blokd.tsx'] })],
});
```

Here the suffix identifies files that Blokd owns in a mixed-framework project. Configure other JSX integrations to exclude those files. With the default configuration, Blokd processes all JSX and TSX. The integration accepts include, exclude and runtimeImport. Set jsxImportSource to @fierst/blokd for Blokd TSX types, or use a file-level JSX import source pragma in a mixed project.

Create `src/components/Panel.blokd.tsx`.

```tsx
/** @jsxImportSource @fierst/blokd */
import type { Ctx, View } from '@fierst/blokd';

type Props = { caption?: View; children?: View };

export function* Panel(props: Props, ctx: Ctx<Props>) {
  let count = 0;
  for (props of ctx) {
    yield (
      <section>
        <h2>{props.caption}</h2>
        {props.children}
        <button onClick={() => count++}>Clicks: {count}</button>
      </section>
    );
  }
}
```

Render it in `src/pages/index.astro`.

```astro
---
import { Panel } from '../components/Panel.blokd';
---
<Panel client:visible>
  <span slot="caption">Cart</span>
  <p>Items in this order</p>
</Panel>
```

The default slot becomes props.children and each named slot becomes the prop of the same name. Astro supplies rendered slot HTML. Render those props as views. With client:visible, the server sends the section and Astro activates it when visible. Use client:load for immediate activation, client:idle for idle time, or client:media="(min-width: 50em)" for a media query. Omit the directive for static HTML. Use client:only="blokd" to mount entirely in the browser.

Astro owns the activation schedule. Its island contains Blokd's claim markers. The client renderer attaches to the existing children, preserves compatible input state and disposes on astro:unmount during client navigation. The standalone installRevival bootstrap belongs to Blokd-rendered documents.

## Sharing State Across Separate Astro Islands (`signal()`)

One of Blokd's biggest strengths inside Astro is **zero-provider cross-island state**: two completely separate islands on an `.astro` page (such as a header cart badge and product cards down the page) can import the same `signal()` module and stay synchronized automatically with zero Context wrappers:

```ts
// src/stores/cart.ts
import { signal } from '@fierst/blokd';

export interface CartItem {
  sku: string;
  title: string;
  qty: number;
}

export const cartItems = signal<CartItem[]>([]);

export function addItemToCart(sku: string, title: string) {
  cartItems.update((prev) => {
    const existing = prev.find((item) => item.sku === sku);
    if (existing) {
      return prev.map((item) => (item.sku === sku ? { ...item, qty: item.qty + 1 } : item));
    }
    return [...prev, { sku, title, qty: 1 }];
  });
}
```

```tsx
// src/components/CartBadge.blokd.tsx
/** @jsxImportSource @fierst/blokd */
import { cartItems } from '../stores/cart';

export function* CartBadge() {
  // Automatically re-renders whenever `cartItems` updates anywhere on the page!
  return () => {
    const total = cartItems().reduce((sum, item) => sum + item.qty, 0);
    return <a href="/cart">Cart ({total})</a>;
  };
}
```

```tsx
// src/components/AddToCart.blokd.tsx
/** @jsxImportSource @fierst/blokd */
import { addItemToCart } from '../stores/cart';

export function* AddToCart(props: { sku: string; title: string }) {
  let justAdded = false;

  return () => (
    <button
      onClick={() => {
        addItemToCart(props.sku, props.title);
        justAdded = true;
      }}
    >
      {justAdded ? 'Added ✓' : `Add ${props.title}`}
    </button>
  );
}
```

```astro
---
// src/pages/shop.astro
import { CartBadge } from '../components/CartBadge.blokd';
import { AddToCart } from '../components/AddToCart.blokd';
---
<header>
  <CartBadge client:load />
</header>

<main>
  <AddToCart client:idle sku="kbd-01" title="Mechanical Keyboard" />
  <AddToCart client:visible sku="mse-02" title="Wireless Mouse" />
</main>
```

## Adapter entry points

The default integration is also exported as blokdAstro. Its types are BlokdAstroOptions, AstroIntegration, AstroRendererConfig and AstroSetupContext. The default export of `@fierst/blokd/astro/server` exposes check and renderToStaticMarkup, also available as named exports. The former selects Blokd components. The latter receives Component, props, slots and optional AstroComponentMetadata and asynchronously returns AstroServerRenderResult with html and optional attrs. AstroServerRenderer describes that contract.

The default export of `@fierst/blokd/astro/client` accepts the island element and returns an async function accepting Component, props, slots and AstroClientOptions (client directive). It claims existing HTML or mounts fresh content for an empty or client-only island. Astro invokes these adapter functions for you.
