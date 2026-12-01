import { describe, expect, it, vi } from 'vite-plus/test';
import { ErrorBoundary, _comp, type Ctx } from '../src/index.ts';
import { renderToStream, renderToStringAsync } from '../src/ssr.ts';

async function readStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const dec = new TextDecoder();
  let out = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    out += dec.decode(value, { stream: true });
  }
  return out + dec.decode();
}

describe('BLK-003 Async Rendering, Streaming SSR & Error Recovery', () => {
  it('streams nested out-of-order async generators and produces valid closed HTML shell + swaps', async () => {
    async function* FastLeaf() {
      yield <p>Fast loading...</p>;
      await new Promise((r) => setTimeout(r, 5));
      yield <p>Fast ready</p>;
    }
    async function* SlowParent() {
      yield <section>Parent loading...</section>;
      await new Promise((r) => setTimeout(r, 25));
      yield (
        <section>
          Slow ready
          <FastLeaf />
        </section>
      );
    }

    const html = await readStream(renderToStream(<SlowParent />));
    expect(html).toContain('Parent loading...');
    expect(html).toContain('Slow ready');
    expect(html).toContain('Fast ready');
    expect(html).toContain('</html>');
  });

  it('catches post-shell-flush async rejection in enclosing ErrorBoundary, invokes onError, and hides stack traces', async () => {
    const onError = vi.fn();

    async function* DelayedFail() {
      yield <div data-loading="true">Loading item...</div>;
      await new Promise((r) => setTimeout(r, 15));
      throw new Error('SECRET_DB_TIMEOUT');
    }

    const html = await readStream(
      renderToStream(
        _comp(ErrorBoundary, {
          onError,
          fallback: (err: unknown) => (
            <div data-fallback="true">Recovered: {(err as Error).message}</div>
          ),
          children: _comp(DelayedFail, {}),
        }),
      ),
    );

    expect(onError).toHaveBeenCalledTimes(1);
    expect(html).toContain('Loading item...');
    expect(html).toContain('Recovered: SECRET_DB_TIMEOUT');
    expect(html).not.toContain('at DelayedFail');
  });

  it('cancels never-resolving async generators and runs cleanup when consumer cancels the stream', async () => {
    const cleaned = vi.fn();
    let abortedSeen = false;

    async function* Forever(_p: {}, ctx: Ctx) {
      ctx.onCleanup(() => cleaned('ctx'));
      ctx.signal.addEventListener('abort', () => {
        abortedSeen = true;
      });
      yield <div>Waiting forever...</div>;
      try {
        await new Promise(() => {});
      } finally {
        cleaned('finally');
      }
    }

    const stream = renderToStream(<Forever />);
    const reader = stream.getReader();
    const first = await reader.read();
    const text = new TextDecoder().decode(first.value);
    expect(text).toContain('Waiting forever...');

    await reader.cancel('client-navigated-away');
    await vi.waitFor(() => {
      expect(abortedSeen).toBe(true);
      expect(cleaned).toHaveBeenCalled();
    });
  });

  it('handles nested ErrorBoundary fallback inside renderToStringAsync without uncaught errors', async () => {
    const outerErr = vi.fn();
    const innerErr = vi.fn();

    async function* BadChild() {
      yield <span>Loading inner</span>;
      await Promise.resolve();
      throw new Error('Inner boom');
    }

    const html = await renderToStringAsync(
      _comp(ErrorBoundary, {
        onError: outerErr,
        fallback: () => <span>Outer fallback</span>,
        children: _comp(ErrorBoundary, {
          onError: innerErr,
          fallback: (e: unknown) => <span>Inner caught: {(e as Error).message}</span>,
          children: _comp(BadChild, {}),
        }),
      }),
    );

    expect(html).toBe('<span>Inner caught: Inner boom</span>');
    expect(innerErr).toHaveBeenCalledTimes(1);
    expect(outerErr).not.toHaveBeenCalled();
  });
});
