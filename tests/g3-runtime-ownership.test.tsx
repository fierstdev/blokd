import { describe, expect, it } from 'vite-plus/test';
import {
  Provider,
  STEP,
  createContext,
  useContext,
  _comp,
  _slot,
  _tpl,
  type Ctx,
  type StepEffect,
} from '../src/index.ts';
import { renderToString, renderToStringAsync } from '../src/ssr.ts';

function step<T>(id: string, run: () => T): StepEffect<T> {
  return {
    [STEP]: {
      id,
      args: [],
      run,
    },
  };
}

describe('BLK-001 Server Runtime Ownership, Generators & Context Isolation', () => {
  it('supports stateless fn, closure generator, multi-phase ctx loop, and yield* delegation with guaranteed single finally cleanup', () => {
    const cleanups: string[] = [];

    function StatelessBadge({ text }: { text: string }) {
      return <span>{text}</span>;
    }

    function* DelegateFlow() {
      try {
        yield step('sub', () => 'delegated');
        return 'ok';
      } finally {
        cleanups.push('delegate');
      }
    }

    function* ClosureView(props: { label: string }, ctx: Ctx<{ label: string }>) {
      const setupCount = 1;
      ctx.onCleanup(() => cleanups.push('closure'));
      return () => (
        <div data-setup={setupCount}>
          <StatelessBadge text={props.label} />
        </div>
      );
    }

    function* MultiPhase(_props: {}, ctx: Ctx) {
      ctx.onCleanup(() => cleanups.push('multiphase'));
      try {
        const res = yield* DelegateFlow();
        for (const p of ctx) {
          yield (
            <section>
              {res}:{String(Object.keys(p).length)}
              <ClosureView label="Inner" />
            </section>
          );
        }
      } finally {
        cleanups.push('multiphase-finally');
      }
    }

    const html = renderToString(_comp(MultiPhase, {}));
    expect(html).toContain('ok:0');
    expect(html).toContain('Inner');
    // Guaranteed cleanup exactly once per owner / delegated generator
    expect(cleanups.filter((x) => x === 'delegate')).toHaveLength(1);
    expect(cleanups.filter((x) => x === 'multiphase-finally')).toHaveLength(1);
    expect(cleanups.filter((x) => x === 'closure')).toHaveLength(1);
    expect(cleanups.filter((x) => x === 'multiphase')).toHaveLength(1);
  });

  it('guarantees finally cleanup runs once even when a delegated generator throws', () => {
    const cleanups: string[] = [];
    function* InnerFail() {
      try {
        const fail = (): never => {
          throw new Error('delegate-fail');
        };
        fail();
        yield null;
      } finally {
        cleanups.push('inner-finally');
      }
    }
    function* OuterFail(_p: {}, ctx: Ctx) {
      ctx.onCleanup(() => cleanups.push('outer-ctx'));
      try {
        yield* InnerFail();
      } finally {
        cleanups.push('outer-finally');
      }
      return <span>unreachable</span>;
    }

    expect(() => renderToString(_comp(OuterFail, {}))).toThrow('delegate-fail');
    expect(cleanups).toEqual(['inner-finally', 'outer-finally', 'outer-ctx']);
  });

  it('isolates tree-scoped Context across independent roots rendered concurrently', async () => {
    const TenantCtx = createContext<string>('default');

    async function* TenantReader() {
      await Promise.resolve();
      const val = useContext(TenantCtx);
      return <b>{val}</b>;
    }

    const tRoot = _tpl('<main><!--blokd:0--></main>', [{ kind: 'node', path: [0, 0] }]);
    const [alphaHtml, betaHtml] = await Promise.all([
      renderToStringAsync(
        <Provider context={TenantCtx} value="alpha">
          {_slot(tRoot, [<TenantReader />])}
        </Provider>,
      ),
      renderToStringAsync(
        <Provider context={TenantCtx} value="beta">
          {_slot(tRoot, [<TenantReader />])}
        </Provider>,
      ),
    ]);

    expect(alphaHtml).toBe('<main><b>alpha</b></main>');
    expect(betaHtml).toBe('<main><b>beta</b></main>');
  });

  it('runs finite async generator setup, resolution, and abort-safe cleanup', async () => {
    const events: string[] = [];
    async function* AsyncLoader({ name }: { name: string }, ctx: Ctx) {
      ctx.onCleanup(() => events.push('cleanup:' + name));
      yield <p>Loading {name}...</p>;
      await Promise.resolve();
      yield <p>Loaded {name}</p>;
    }
    const html = await renderToStringAsync(<AsyncLoader name="Blokd" />);
    expect(html).toBe('<p>Loaded Blokd</p>');
    expect(events).toEqual(['cleanup:Blokd']);
  });
});
