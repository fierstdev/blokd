import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Provider, createContext, render, signal, useContext, type Ctx } from '@fierst/blokd';

let rootA: HTMLDivElement;
let rootB: HTMLDivElement;
const disposers: (() => void)[] = [];

const flush = () => new Promise<void>((r) => queueMicrotask(r));

beforeEach(() => {
  rootA = document.createElement('div');
  rootB = document.createElement('div');
  document.body.append(rootA, rootB);
});

afterEach(() => {
  while (disposers.length) disposers.pop()?.();
  rootA.remove();
  rootB.remove();
});

describe('BLK-001 Browser Runtime Ownership, Generators, Keys & Focus', () => {
  it('runs generator setup once, reads live props Proxy, responds to external ctx.refresh(), and runs cleanups once', async () => {
    let setupRuns = 0;
    let cleaned = 0;
    let externalValue = 'ext-0';
    let triggerRefresh: (() => void) | null = null;
    const parentLabel = signal('v1');

    function* Child(props: { label: string }, ctx: Ctx<{ label: string }>) {
      setupRuns++;
      let count = 0;
      triggerRefresh = () => ctx.refresh();
      ctx.onCleanup(() => {
        cleaned++;
      });

      return () => (
        <div>
          <span data-testid="meta">
            {props.label}:{externalValue}:{count}
          </span>
          <button type="button" onClick={() => count++}>
            inc
          </button>
        </div>
      );
    }

    function Host() {
      return <Child label={parentLabel()} />;
    }

    const dispose = render(<Host />, rootA);
    disposers.push(dispose);

    expect(setupRuns).toBe(1);
    expect(rootA.querySelector('[data-testid="meta"]')!.textContent).toBe('v1:ext-0:0');

    rootA.querySelector('button')!.click();
    await flush();
    expect(rootA.querySelector('[data-testid="meta"]')!.textContent).toBe('v1:ext-0:1');

    parentLabel.set('v2');
    await flush();
    expect(setupRuns).toBe(1);
    expect(rootA.querySelector('[data-testid="meta"]')!.textContent).toBe('v2:ext-0:1');

    externalValue = 'ext-1';
    triggerRefresh!();
    await flush();
    expect(rootA.querySelector('[data-testid="meta"]')!.textContent).toBe('v2:ext-1:1');

    dispose();
    expect(cleaned).toBe(1);
  });

  it('isolates tree Context across two independent render() roots', () => {
    const ModeCtx = createContext('light');

    function Reader({ tag }: { tag: string }) {
      const mode = useContext(ModeCtx);
      return (
        <span data-tag={tag}>
          {tag}:{mode}
        </span>
      );
    }

    disposers.push(
      render(
        <Provider context={ModeCtx} value="alpha">
          <Reader tag="A" />
        </Provider>,
        rootA,
      ),
      render(
        <Provider context={ModeCtx} value="beta">
          <Reader tag="B" />
        </Provider>,
        rootB,
      ),
    );

    expect(rootA.textContent).toBe('A:alpha');
    expect(rootB.textContent).toBe('B:beta');
  });

  it('preserves DOM node identity, focus, and input selection across keyed list reorder and warns on duplicate keys', async () => {
    const items = signal([
      { id: 'a', label: 'Alpha' },
      { id: 'b', label: 'Beta' },
      { id: 'c', label: 'Gamma' },
    ]);

    function ListHost() {
      return (
        <ul>
          {items().map((it) => (
            <li key={it.id} data-id={it.id}>
              <input value={it.label} aria-label={it.label} />
            </li>
          ))}
        </ul>
      );
    }

    disposers.push(render(<ListHost />, rootA));
    const betaInput = rootA.querySelector('li[data-id="b"] input') as HTMLInputElement;
    betaInput.focus();
    betaInput.setSelectionRange(1, 3);
    expect(document.activeElement).toBe(betaInput);

    items.set([
      { id: 'c', label: 'Gamma' },
      { id: 'b', label: 'Beta' },
      { id: 'a', label: 'Alpha' },
    ]);
    await flush();

    const movedInput = rootA.querySelector('li[data-id="b"] input') as HTMLInputElement;
    expect(movedInput).toBe(betaInput);
    expect(document.activeElement).toBe(betaInput);
    expect(movedInput.selectionStart).toBe(1);
    expect(movedInput.selectionEnd).toBe(3);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      items.set([
        { id: 'dup', label: 'First' },
        { id: 'dup', label: 'Second' },
      ]);
      await flush();
      expect(rootA.querySelectorAll('li')).toHaveLength(2);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
