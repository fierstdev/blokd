import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  STEP,
  render,
  claim,
  signal,
  createContext,
  provide,
  useContext,
  _setReceiptResolver,
  type Ctx,
  type StepEffect,
} from '@fierst/blokd';
import { renderToStringAsync } from '@fierst/blokd/ssr';

let root: HTMLDivElement;
let dispose: (() => void) | null = null;

const flush = () => new Promise<void>((r) => queueMicrotask(r));

beforeEach(() => {
  root = document.createElement('div');
  document.body.appendChild(root);
});

afterEach(() => {
  _setReceiptResolver(null);
  dispose?.();
  dispose = null;
  root.remove();
});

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

describe('c7t core primitives in browser', () => {
  it('revives STEP + return () => <JSX /> synchronously in 0 microtasks without calling server fn', async () => {
    const rpcSpy = vi.fn(async () => [{ id: '1', title: 'Fetched from network', done: false }]);

    function* TaskBoard() {
      let tasks = yield* stepCall('tasks#get', [], rpcSpy);
      let draft = '';

      return () => (
        <section>
          <input bind:value={draft} aria-label="Draft" />
          <button
            type="button"
            onClick={() => {
              if (!draft.trim()) return;
              tasks = [
                ...tasks,
                { id: String(tasks.length + 1), title: draft.trim(), done: false },
              ];
              draft = '';
            }}
          >
            Add
          </button>
          <ul>
            {tasks.map((t) => (
              <li key={t.id}>{t.title}</li>
            ))}
          </ul>
        </section>
      );
    }
    (TaskBoard as any).__blokdSrc = '/TaskBoard.tsx#default';

    // Render on SSR (records receipt step)
    rpcSpy.mockResolvedValueOnce([{ id: '1', title: 'SSR Task', done: false }]);
    const ssrHtml = await renderToStringAsync(<TaskBoard />, { revive: true });
    expect(rpcSpy).toHaveBeenCalledTimes(1);
    rpcSpy.mockClear();

    root.innerHTML = ssrHtml;
    const island = root.querySelector('blokd-island')!;
    const existingLi = island.querySelector('li')!;

    // Claim synchronously: zero network calls, adopts existing DOM node in-place!
    const handle = claim(TaskBoard, {}, island);
    dispose = () => handle.dispose();

    expect(rpcSpy).not.toHaveBeenCalled();
    expect(island.querySelector('li')).toBe(existingLi);
    expect(existingLi.textContent).toBe('SSR Task');

    // Interact with bind:value and local let mutation
    const input = island.querySelector('input')!;
    input.value = 'Ship c7t';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();

    island.querySelector('button')!.click();
    await flush();

    const items = [...island.querySelectorAll('li')].map((el) => el.textContent);
    expect(items).toEqual(['SSR Task', 'Ship c7t']);
    expect(input.value).toBe('');
  });

  it('supports optimistic let updates before and after async event handlers in return () => <JSX />', async () => {
    let resolveRpc!: (val: string) => void;
    const saveItem = () =>
      new Promise<string>((r) => {
        resolveRpc = r;
      });

    function* OptimisticForm() {
      let status = 'idle';
      return () => (
        <button
          onClick={async () => {
            status = 'saving...';
            status = await saveItem();
          }}
        >
          {status}
        </button>
      );
    }

    dispose = render(<OptimisticForm />, root);
    const btn = root.querySelector('button')!;
    expect(btn.textContent).toBe('idle');

    btn.click();
    await flush();
    expect(btn.textContent).toBe('saving...');

    resolveRpc('saved!');
    await Promise.resolve();
    await flush();
    expect(btn.textContent).toBe('saved!');
  });

  it('pauses for await (props of ctx) between clicks without spinning microtasks', async () => {
    let renders = 0;

    async function* AsyncWizard(_props: {}, ctx: Ctx) {
      let step = 1;
      for await (const _ of ctx) {
        renders++;
        yield <button onClick={() => step++}>Step {step}</button>;
      }
    }

    dispose = render(<AsyncWizard />, root);
    await flush();
    await new Promise((r) => setTimeout(r, 15));
    expect(renders).toBe(1);
    expect(root.querySelector('button')!.textContent).toBe('Step 1');

    root.querySelector('button')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(renders).toBe(2);
    expect(root.querySelector('button')!.textContent).toBe('Step 2');
  });

  it('inherits ancestor island context across nested route boundaries', async () => {
    const UserCtx = createContext({ user: signal('Guest') });

    function Outlet(props: { children?: any }) {
      if (props.children !== undefined) {
        return <div class="outlet">{props.children}</div>;
      }
      return <div class="outlet" />;
    }
    (Outlet as any).__blokdBoundary = true;
    (Outlet as any).__blokdOwnerSrc = '/outlet.js#Outlet';

    function Layout(props: { children?: any }) {
      const user = signal('Ada');
      provide(UserCtx, { user });
      return () => (
        <div>
          <button class="logout" onClick={() => user.set('Signed Out')}>
            Logout
          </button>
          {props.children}
        </div>
      );
    }
    (Layout as any).__blokdOwnerSrc = '/layout.js#Layout';

    function ChildRoute() {
      const { user } = useContext(UserCtx);
      return () => <span class="who">{user()}</span>;
    }
    (ChildRoute as any).__blokdOwnerSrc = '/child.js#ChildRoute';

    const ssrHtml = await renderToStringAsync(
      <Layout>
        <Outlet>
          <ChildRoute />
        </Outlet>
      </Layout>,
      { revive: true },
    );

    root.innerHTML = ssrHtml;
    const [outerIsland, innerIsland] = [...root.querySelectorAll('blokd-island')];
    expect(outerIsland).toBeTruthy();
    expect(innerIsland).toBeTruthy();

    const hOuter = claim(Layout, { children: <Outlet /> }, outerIsland);
    expect(innerIsland.isConnected).toBe(true);
    const hInner = claim(ChildRoute, {}, innerIsland);
    dispose = () => {
      hInner.dispose();
      hOuter.dispose();
    };

    expect(innerIsland.querySelector('.who')!.textContent).toBe('Ada');
    outerIsland.querySelector<HTMLButtonElement>('.logout')!.click();
    await flush();
    expect(innerIsland.querySelector('.who')!.textContent).toBe('Signed Out');
  });

  it('keeps props.x reactive inside return () => <JSX /> across parent updates while preserving local let state', async () => {
    function CounterBadge(props: { label: string }) {
      let clicks = 0;
      return () => (
        <button class="badge" onClick={() => clicks++}>
          {props.label}:{clicks}
        </button>
      );
    }

    function Parent() {
      let label = 'Alpha';
      return () => (
        <div>
          <button class="rename" onClick={() => (label = 'Beta')}>
            Rename
          </button>
          <CounterBadge label={label} />
        </div>
      );
    }

    dispose = render(<Parent />, root);
    const badge = root.querySelector<HTMLButtonElement>('.badge')!;
    expect(badge.textContent).toBe('Alpha:0');

    badge.click();
    await flush();
    expect(badge.textContent).toBe('Alpha:1');

    root.querySelector<HTMLButtonElement>('.rename')!.click();
    await flush();
    // Updated `props.label` read automatically without `(nextProps) =>`, and `clicks` stayed `1`!
    expect(badge.textContent).toBe('Beta:1');
  });
});
