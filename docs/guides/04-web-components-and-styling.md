# 04. Unified Web Components & Native Styling

Blokd eliminates the split between "framework component" and "Web Component." You write **one** `function*` component and register it with `defineElement()` whenever you want to expose it as a standard HTML Custom Element.

---

## 1. Write Once, Mount Anywhere

```tsx
import { defineElement, css } from '@fierst/blokd';

export function* Counter(props: { start?: number; label?: string }) {
  let count = props.start ?? 0;

  return () => (
    <button onClick={() => count++}>
      {props.label ?? 'Clicks'}: {count}
    </button>
  );
}

defineElement('blokd-counter', Counter, {
  props: { start: 'number', label: 'string' },
  shadow: true,
  styles: css`
    button {
      padding: 0.5rem 1rem;
      border-radius: 999px;
      background: #0071e3;
      color: white;
      border: none;
      cursor: pointer;
    }
  `,
});
```

### What `defineElement()` Handles Automatically

- **Typed Attribute Coercion:** Declaring `{ start: 'number', open: 'boolean', config: 'json' }` parses HTML string attributes before passing them into `Counter`—your component never writes `Number(props.start)`. Omitted `'boolean'` attributes default to `false` (rather than `undefined`) so boolean checks remain predictable.
- **JS Property, Late Registration & Live Proxy Sync:** Setting `el.label = 'Score'` in JavaScript or `el.setAttribute('label', 'Score')` in HTML updates `props.label` automatically inside `return () => (...)` (or `for (props of ctx)`). Even if an element is created and assigned own properties _before_ `defineElement()` registers its tag name, `connectedCallback()` upgrades those pre-set own properties automatically.
- **Automatic Cleanup:** `disconnectedCallback()` aborts `ctx.signal`, runs `ctx.onCleanup()` callbacks, and calls `gen.return()` on active generator loops cleanly.
- **Shared Signals Work Across Shadow Boundaries:** If `Counter` reads a shared `signal()`, updating that signal wakes up both `<Counter />` and `<blokd-counter>` simultaneously.

---

## 2. Styling: `@scope` vs. Shadow DOM

- **Light DOM (`scope`):** Ideal for app-level UI where global typography and CSS custom properties (`--surface`, `--text`) should cascade naturally while preventing component classes from leaking out. `scope` uses native CSS `@scope (.cls)` and falls back automatically to nested selector rules (`.cls { ... }`) on engines without `CSSScopeRule`.
  ```tsx
  import { scope } from '@fierst/blokd';

  const cardClass = scope`
    :scope { padding: 1.25rem; border-radius: 14px; border: 1px solid var(--border); }
    h3 { margin: 0 0 0.5rem; }
  `;

  export function Card({ title, children }: any) {
    return (
      <section class={cardClass}>
        <h3>{title}</h3>
        {children}
      </section>
    );
  }
  ```
- **Shadow DOM (`css` or CSS Module Scripts):** Ideal for portable Web Components (`defineElement(..., { shadow: true | 'open' | 'closed', styles })`) where strict style encapsulation is desired. Any active `scope` stylesheets (`CSSStyleSheet`) are also automatically adopted into `defineElement()` shadow roots (alongside explicit `styles`) so `scope`-styled components work seamlessly inside Shadow DOM without bleeding styles into the host document.
  - Note on SSR: `scope` generates deterministic class names on both server and client and attaches `document.adoptedStyleSheets` in the browser. When zero-FOUC styling is required on the very first server-rendered paint before JS runs, pair your components with an external `.css` stylesheet linked in `<head>`.

---

## 3. Dynamic Styling Directives (`class:*`, `style:*`, `var:*`)

Blokd compiles conditional classes, individual inline styles, and CSS custom properties directly into targeted DOM attribute/style patches—and merges them into a single clean `class` / `style` attribute during SSR:

```tsx
export function* MeterBar(props: { label: string; initial?: number }) {
  let percent = props.initial ?? 65;

  return () => (
    <div
      class="meter"
      class:critical={percent > 90}
      class:healthy={percent <= 90}
      var:fill={`${percent}%`}
      style:opacity={percent === 0 ? '0.5' : '1'}
    >
      <span>
        {props.label}: {percent}%
      </span>
      <input type="range" min="0" max="100" bind:value={percent} />
    </div>
  );
}
```

---

## 4. Real-World Example: Embeddable Color Swatch Custom Element with `CustomEvent`

Design-system teams often need components that work inside plain HTML, CMS content, or non-Blokd apps while emitting standard DOM events:

```tsx
import { css, defineElement } from '@fierst/blokd';

const SWATCH_STYLES = css`
  :host {
    display: inline-flex;
    gap: 0.5rem;
    align-items: center;
  }
  button {
    width: 2rem;
    height: 2rem;
    border-radius: 50%;
    border: 2px solid transparent;
    background: var(--swatch);
    cursor: pointer;
  }
  button[aria-pressed='true'] {
    border-color: currentColor;
    transform: scale(1.1);
  }
`;

export function* SwatchPicker(props: { colors?: string[]; value?: string }) {
  let hostEl: HTMLElement | null = null;
  let selected = props.value ?? '#0071e3';
  let lastExternalValue = props.value;

  return () => {
    const palette = props.colors ?? ['#0071e3', '#34c759', '#ff9500', '#ff3b30'];
    if (props.value !== lastExternalValue) {
      lastExternalValue = props.value;
      if (props.value) selected = props.value;
    }

    return (
      <div
        role="radiogroup"
        aria-label="Theme color"
        ref={(el) => {
          hostEl = (el.getRootNode() as ShadowRoot)?.host as HTMLElement | null;
        }}
      >
        {palette.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-label={hex}
            aria-pressed={selected === hex}
            var:swatch={hex}
            onClick={() => {
              selected = hex;
              hostEl?.dispatchEvent(
                new CustomEvent('swatch-change', {
                  detail: { color: hex },
                  bubbles: true,
                  composed: true,
                }),
              );
            }}
          />
        ))}
      </div>
    );
  };
}

defineElement('blokd-swatch-picker', SwatchPicker, {
  props: { colors: 'json', value: 'string' },
  shadow: 'open',
  styles: SWATCH_STYLES,
});
```

Any page—vanilla HTML, Markdown, or another framework—can now drop in `<blokd-swatch-picker colors='["#111","#0071e3"]' value="#0071e3"></blokd-swatch-picker>` and listen for bubbling `swatch-change` events.
