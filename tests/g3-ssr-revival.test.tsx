import { describe, expect, it } from 'vite-plus/test';
import { _comp } from '../src/index.ts';
import { renderDocument, renderToString } from '../src/ssr.ts';

describe('BLK-004 SSR Revival Serialization, Zero-Island Mode & Script Security', () => {
  it('omits revival bootstrap script when revive: auto renders zero interactive islands and keeps native links/forms', () => {
    function StaticPage() {
      return (
        <main>
          <a href="/docs">Docs</a>
          <form action="/submit" method="post">
            <input name="email" type="email" />
            <button type="submit">Send</button>
          </form>
        </main>
      );
    }

    const doc = renderDocument(<StaticPage />, {
      title: 'Static Page',
      revive: 'auto',
    });

    expect(doc).not.toContain('<blokd-island');
    expect(doc).not.toContain('installRevival');
    expect(doc).toContain('<a href="/docs">Docs</a>');
    expect(doc).toContain('<form action="/submit" method="post">');
  });

  it('neutralizes </script> and attribute breakouts in island props while preserving CSP nonces', () => {
    function* InteractiveWidget(props: { payload: string }) {
      return () => <span>{props.payload}</span>;
    }
    (InteractiveWidget as any).__blokdSrc = '/src/Widget.tsx#InteractiveWidget';

    const hostile = '"><script>evil()</script><!--';
    const doc = renderDocument(_comp(InteractiveWidget, { payload: hostile }), {
      title: 'Nonce & Injection Guard',
      revive: 'auto',
      nonce: 'csp-nonce-xyz',
    });

    expect(doc).toContain('<blokd-island');
    expect(doc).toContain('nonce="csp-nonce-xyz"');
    expect(doc).not.toContain('<script>evil()</script>');
  });

  it('does not leak shared module-level state across sequential SSR island renders', () => {
    function* CounterIsland({ start }: { start: number }) {
      const val = start;
      return () => <output>{val}</output>;
    }
    (CounterIsland as any).__blokdSrc = '/src/Counter.tsx#CounterIsland';

    const first = renderToString(_comp(CounterIsland, { start: 10 }), { revive: true });
    const second = renderToString(_comp(CounterIsland, { start: 99 }), { revive: true });

    expect(first).toContain('<!--blokd-s:0-->10<!--blokd:0-->');
    expect(second).toContain('<!--blokd-s:0-->99<!--blokd:0-->');
    expect(second).not.toContain('10');
  });
});
