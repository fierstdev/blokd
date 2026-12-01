import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { html, render, signal } from '@fierst/blokd';

let root: HTMLDivElement;
let dispose: (() => void) | null = null;

const flush = () => new Promise<void>((r) => queueMicrotask(r));

beforeEach(() => {
  root = document.createElement('div');
  document.body.appendChild(root);
});

afterEach(() => {
  dispose?.();
  dispose = null;
  root.remove();
});

describe('BLK-002 Browser DOM Compiler Semantics', () => {
  it('applies spread order, boolean/null/aria attributes, class:/style:/var: directives, and SVG namespaces', async () => {
    const active = signal(true);
    const val = signal('initial');
    const checked = signal(true);
    const extra: Record<string, unknown> = { 'data-from-spread': 'yes', title: 'overridden' };

    function App() {
      return (
        <div>
          <div
            {...extra}
            title="explicit-wins"
            data-missing={null as unknown as string}
            aria-expanded={active()}
            class:is-on={active()}
            style:marginLeft="12px"
            var:gap="6px"
          >
            Box
          </div>
          <svg viewBox="0 0 10 10">
            <circle cx="5" cy="5" r="4" />
          </svg>
          <input id="txt" bind:value={val} />
          <input id="chk" type="checkbox" bind:checked={checked} />
          {html`<p data-html-tpl="1">Safe text</p>`}
        </div>
      );
    }

    dispose = render(<App />, root);
    const box = root.querySelector('[data-from-spread]') as HTMLDivElement;
    expect(box.getAttribute('title')).toBe('explicit-wins');
    expect(box.hasAttribute('data-missing')).toBe(false);
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(box.classList.contains('is-on')).toBe(true);
    expect(box.style.marginLeft).toBe('12px');
    expect(box.style.getPropertyValue('--gap')).toBe('6px');

    const circle = root.querySelector('circle')!;
    expect(circle.namespaceURI).toBe('http://www.w3.org/2000/svg');

    const txt = root.querySelector('#txt') as HTMLInputElement;
    expect(txt.value).toBe('initial');
    txt.value = 'typed';
    txt.dispatchEvent(new Event('input', { bubbles: true }));
    expect(val()).toBe('typed');

    const chk = root.querySelector('#chk') as HTMLInputElement;
    expect(chk.checked).toBe(true);
    chk.checked = false;
    chk.dispatchEvent(new Event('change', { bubbles: true }));
    expect(checked()).toBe(false);

    active.set(false);
    await flush();
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(box.classList.contains('is-on')).toBe(false);
    expect(root.querySelector('[data-html-tpl="1"]')!.textContent).toBe('Safe text');
  });
});
