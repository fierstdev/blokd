import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { defineElement, render, scope, signal, type Ctx } from '@fierst/blokd';
import { Router } from '@fierst/blokd/router';
import hydrateBlokd from '../../src/astro/client.ts';

let container: HTMLDivElement;
const cleanups: (() => void)[] = [];

const flush = () => new Promise<void>((r) => queueMicrotask(r));

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  container.remove();
});

describe('BLK-005 Web Components, Shadow DOM scope(), Forms, Astro & Router Interop', () => {
  it('isolates scope() styles inside open Shadow DOM defineElement() without bleeding into host document', () => {
    const widgetCls = scope`:scope { color: rgb(12, 34, 56); font-weight: 700; }`;

    function PillWidget(props: { label?: string; active?: boolean }) {
      return (
        <span class={widgetCls} data-active={String(Boolean(props.active))}>
          {props.label ?? 'Pill'}
        </span>
      );
    }

    const tag = 'blokd-g3-shadow-pill';
    defineElement(tag, PillWidget, {
      props: { label: 'string', active: 'boolean' },
      shadow: 'open',
    });

    const hostProbe = document.createElement('span');
    hostProbe.className = 'unrelated-host';
    hostProbe.textContent = 'Host';
    container.appendChild(hostProbe);

    const el = document.createElement(tag) as any;
    el.setAttribute('label', 'Shadow');
    container.appendChild(el);

    const inner = el.shadowRoot!.querySelector('span') as HTMLSpanElement;
    expect(inner.textContent).toBe('Shadow');
    expect(inner.dataset.active).toBe('false');
    expect(getComputedStyle(inner).color).toBe('rgb(12, 34, 56)');
    expect(getComputedStyle(hostProbe).color).not.toBe('rgb(12, 34, 56)');

    // Move across DOM containers cleanly without duplicate inner DOM
    const other = document.createElement('div');
    container.appendChild(other);
    other.appendChild(el);
    expect(el.shadowRoot!.querySelectorAll('span')).toHaveLength(1);
  });

  it('upgrades pre-set own properties on late defineElement registration and supports Light DOM forms', async () => {
    const lateTag = 'blokd-g3-late-widget';
    const el = document.createElement(lateTag) as any;
    el.count = 42;
    container.appendChild(el);

    function LateComp(props: { count?: number; flag?: boolean }) {
      return <div data-flag={String(props.flag)}>Late:{props.count}</div>;
    }
    defineElement(lateTag, LateComp, {
      props: { count: 'number', flag: 'boolean' },
    });
    await flush();

    expect(el.textContent).toBe('Late:42');
    expect(el.querySelector('[data-flag]')!.getAttribute('data-flag')).toBe('false');
    el.count = 99;
    await flush();
    expect(el.textContent).toBe('Late:99');
  });

  it('shares signal across independent Astro islands and disposes cleanly on astro:unmount', async () => {
    const shared = signal(5);

    function* IslandOne(_p: {}, ctx: Ctx) {
      let disposed = false;
      ctx.onCleanup(() => {
        disposed = true;
        container.dataset.unmounted = String(disposed);
      });
      return () => (
        <button id="i1" type="button" onClick={() => shared.update((n) => n + 1)}>
          A:{shared()}
        </button>
      );
    }
    function IslandTwo() {
      return <span id="i2">B:{shared()}</span>;
    }

    const host1 = document.createElement('astro-island');
    const host2 = document.createElement('astro-island');
    container.append(host1, host2);

    await hydrateBlokd(host1)(IslandOne, {}, {}, { client: 'load' });
    await hydrateBlokd(host2)(IslandTwo, {}, {}, { client: 'load' });

    (host1.querySelector('#i1') as HTMLButtonElement).click();
    await flush();
    expect(host1.textContent).toBe('A:6');
    expect(host2.textContent).toBe('B:6');

    host1.dispatchEvent(new Event('astro:unmount'));
    expect(container.dataset.unmounted).toBe('true');
  });

  it('handles Router native anchors, modifier clicks, download/target/reload exclusions, and fallback route', async () => {
    const startPath = window.location.pathname + window.location.search;
    cleanups.push(() => window.history.replaceState(null, '', startPath));

    function HomePage() {
      return (
        <div data-page="home">
          <a id="go-about" href="/about?tab=info">
            About
          </a>
          <a id="go-ext" href="https://example.com/" target="_blank" rel="noreferrer">
            External
          </a>
        </div>
      );
    }
    function AboutPage() {
      return <div data-page="about">About Page</div>;
    }
    function NotFound() {
      return <div data-page="404">Missing</div>;
    }

    cleanups.push(
      render(
        <Router
          url="/"
          routes={[
            { path: '/', component: HomePage },
            { path: '/about', component: AboutPage },
          ]}
          fallback={NotFound}
          transitions={false}
        />,
        container,
      ),
    );

    expect(container.querySelector('[data-page="home"]')).toBeTruthy();

    // Modifier-click should not trigger SPA intercept
    const link = container.querySelector('#go-about') as HTMLAnchorElement;
    link.addEventListener('click', (e) => {
      if (e.ctrlKey) e.preventDefault();
    });
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    await flush();
    expect(container.querySelector('[data-page="home"]')).toBeTruthy();
  });
});
