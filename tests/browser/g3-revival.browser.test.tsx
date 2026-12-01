import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { claim, _comp } from '@fierst/blokd';
import { installRevival } from '@fierst/blokd/revive';
import { renderToString } from '@fierst/blokd/ssr';

let host: HTMLDivElement;
let cleanupRevive: (() => void) | null = null;
let claimHandle: { dispose(): void } | null = null;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  cleanupRevive?.();
  cleanupRevive = null;
  claimHandle?.dispose();
  claimHandle = null;
  host.remove();
});

describe('BLK-004 Browser SSR Claim, Input Selection & Revival Error Handling', () => {
  it('preserves DOM node identity and active input cursor selection across claim() + first interaction', async () => {
    function* SearchIsland() {
      let query = 'hello';
      let clicks = 0;
      return () => (
        <div>
          <input value={query} aria-label="Search" onInput={(e: any) => (query = e.target.value)} />
          <button type="button" onClick={() => clicks++}>
            Go ({clicks})
          </button>
        </div>
      );
    }

    host.innerHTML = renderToString(_comp(SearchIsland, {}), { revive: true, _inIsland: true });
    const ssrInput = host.querySelector('input')!;
    const ssrBtn = host.querySelector('button')!;
    ssrInput.focus();
    ssrInput.setSelectionRange(1, 4);

    claimHandle = claim(SearchIsland, {}, host);
    expect(host.querySelector('input')).toBe(ssrInput);
    expect(host.querySelector('button')).toBe(ssrBtn);
    expect(document.activeElement).toBe(ssrInput);
    expect(ssrInput.selectionStart).toBe(1);
    expect(ssrInput.selectionEnd).toBe(4);

    ssrBtn.click();
    await new Promise<void>((r) => queueMicrotask(() => r()));
    expect(ssrBtn.textContent).toBe('Go (1)');
    expect(host.querySelectorAll('button')).toHaveLength(1);
  });

  it('dispatches blokd:revival-error when module chunk 404s without unhandled crashes', async () => {
    cleanupRevive = installRevival();
    host.innerHTML =
      '<blokd-island data-blokd-src="/nonexistent-404-chunk.mjs#Missing"><button id="bad-btn">Wake</button></blokd-island>';

    const errors: unknown[] = [];
    const onRevivalError = (e: Event) => {
      errors.push((e as CustomEvent).detail);
    };
    document.addEventListener('blokd:revival-error', onRevivalError);

    try {
      (host.querySelector('#bad-btn') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 40));
      expect(errors.length).toBe(1);
    } finally {
      document.removeEventListener('blokd:revival-error', onRevivalError);
    }
  });
});
