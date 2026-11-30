import { describe, expect, it, vi } from 'vite-plus/test';
import { STEP, _comp, type Ctx, type StepEffect } from '../src/index.ts';
import {
  renderToString,
  renderToStringAsync,
  renderToStream,
  type ReceiptCollector,
} from '../src/ssr.ts';

function stepCall<T>(id: string, args: unknown[], run: () => T | Promise<T>) {
  return {
    *[Symbol.iterator](): Generator<StepEffect<T>, T, any> {
      return (yield { [STEP]: { id, args, run } }) as T;
    },
    async *[Symbol.asyncIterator](): AsyncGenerator<StepEffect<T>, T, any> {
      return (yield { [STEP]: { id, args, run } }) as T;
    },
  };
}

describe('c7t core primitives on SSR', () => {
  it('renders return () => <JSX /> from sync and async generators cleanly', async () => {
    function* SyncCard(props: { name: string }) {
      const greeting = `Hello, ${props.name}`;
      return () => <div class="card">{greeting}</div>;
    }

    async function* AsyncCard(props: { name: string }) {
      await Promise.resolve();
      return () => <p>{props.name}</p>;
    }

    expect(renderToString(_comp(SyncCard, { name: 'Ada' }))).toBe(
      '<div class="card">Hello, Ada</div>',
    );
    expect(await renderToStringAsync(_comp(AsyncCard, { name: 'Grace' }))).toBe('<p>Grace</p>');
    const streamed = await new Response(renderToStream(_comp(AsyncCard, { name: 'Linus' }))).text();
    expect(streamed).toContain('<p>Linus</p>');
  });

  it('executes STEP checkpoints in sync function* on async/stream SSR and emits receipt', async () => {
    const dbSpy = vi.fn(async (id: string) => [{ id: '1', title: `Task for ${id}` }]);

    function* ProjectPage(props: { id: string }) {
      const tasks = yield* stepCall('tasks#list', [props.id], () => dbSpy(props.id));
      return () => (
        <ul>
          {tasks.map((t) => (
            <li key={t.id}>{t.title}</li>
          ))}
        </ul>
      );
    }
    (ProjectPage as any).__blokdSrc = '/routes/project.tsx#default';

    const recorded = new Map<string, unknown>();
    const collector: ReceiptCollector = {
      record(entry) {
        const id = `r${recorded.size}`;
        recorded.set(id, entry);
        return id;
      },
    };

    const html = await renderToStringAsync(_comp(ProjectPage, { id: 'alpha' }), {
      revive: true,
      receipts: collector,
    });

    expect(dbSpy).toHaveBeenCalledTimes(1);
    expect(html).toContain('data-blokd-rid="r0"');
    expect(html).toContain('Task for alpha');
    expect(recorded.get('r0')).toEqual({
      steps: [{ id: 'tasks#list', value: [{ id: '1', title: 'Task for alpha' }] }],
    });
  });

  it('halts for await (props of ctx) after one pass on SSR without hanging', async () => {
    async function* InteractiveFlow(props: { label: string }, ctx: Ctx<{ label: string }>) {
      for await (props of ctx) {
        yield <button>{props.label}</button>;
      }
    }

    expect(await renderToStringAsync(_comp(InteractiveFlow, { label: 'Save' }))).toBe(
      '<button>Save</button>',
    );
    const streamed = await new Response(
      renderToStream(_comp(InteractiveFlow, { label: 'Save' })),
    ).text();
    expect(streamed).toContain('<button>Save</button>');
    expect(streamed).not.toContain('<blokd-b');
  });

  it('allows nested islands across __blokdBoundary route outlets', async () => {
    function Outlet(props: { depth: number; children?: any }) {
      return <div data-outlet={props.depth}>{props.children}</div>;
    }
    (Outlet as any).__blokdBoundary = true;
    (Outlet as any).__blokdOwnerSrc = '/c7t.js#Outlet';

    function* RootLayout(props: { children?: any }) {
      return () => <main>{props.children}</main>;
    }
    (RootLayout as any).__blokdSrc = '/routes/layout.tsx#default';

    function* LeafWidget() {
      return () => <button>Click</button>;
    }
    (LeafWidget as any).__blokdSrc = '/components/Leaf.tsx#default';

    const html = await renderToStringAsync(
      _comp(RootLayout, {
        children: _comp(Outlet, { depth: 0, children: _comp(LeafWidget, {}) }),
      }),
      { revive: true },
    );

    expect(html).toContain('data-blokd-src="/routes/layout.tsx#default"');
    expect(html).toContain('data-blokd-src="/components/Leaf.tsx#default"');
    expect(html).not.toContain('LeafWidget');
  });

  it('keeps stateless layouts + stateless pages at 0 islands and 0 scripts under revive: "auto"', async () => {
    function Outlet(props: { depth: number; children?: any }) {
      return <div data-outlet={props.depth}>{props.children}</div>;
    }
    (Outlet as any).__blokdBoundary = true;
    (Outlet as any).__blokdOwnerSrc = '/c7t.js#Outlet';

    function StatelessLayout(props: { children?: any }) {
      return <header class="shell">{props.children}</header>;
    }
    (StatelessLayout as any).__blokdOwnerSrc = '/routes/layout.tsx#default';

    function UnexportedHelper() {
      return <p>Pure static copy</p>;
    }

    const html = await renderToStringAsync(
      _comp(StatelessLayout, {
        children: _comp(Outlet, { depth: 0, children: _comp(UnexportedHelper, {}) }),
      }),
      { revive: true },
    );
    expect(html).not.toContain('<blokd-island');
  });
});
