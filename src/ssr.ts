// Blokd Universal SSR — Sync, Async, & Out-of-Order Streaming SSR
// Features:
//   - Single-pass generator rendering with guaranteed `finally` cleanup
//   - Full attribute merging for `class:*`, `style:*`, `var:*`, `style` objects, & `{...spread}`
//   - Range anchor preservation (`<!--blokd-s:N-->...<!--blokd:N-->`) inside revived islands for exact `claim()`
//   - Per-request tree-scoped Context isolation (zero cross-request leakage in edge isolates)
//   - `renderToStringAsync()` & `renderToStream()` (`ReadableStream`) for `async function*` components

import {
  SLOT,
  COMP,
  STEP,
  _runWithContext,
  _setAsyncContextStorage,
  isAttributeName,
  bindingSetter,
  isAsyncComponentResult,
  isSyncComponentResult,
  isStepEffect,
  type ClaimReceipt,
  type RecordedStepResult,
  type SlotView,
  type View,
} from './runtime.ts';

function escapeHtml(str: unknown): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatCssScalar(val: unknown): string {
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  return '';
}

function toKebab(prop: string): string {
  return prop.startsWith('--') ? prop : prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
}

function parseStyleString(cssText: string, styles: Map<string, string>) {
  for (const decl of cssText.split(';')) {
    const idx = decl.indexOf(':');
    if (idx === -1) continue;
    const k = decl.slice(0, idx).trim();
    const v = decl.slice(idx + 1).trim();
    if (k && v) styles.set(k, v);
  }
}

function applyAttrEntry(
  name: string,
  val: unknown,
  classes: Set<string>,
  styles: Map<string, string>,
  extraAttrs: Map<string, string>,
) {
  if (!isAttributeName(name) || /^on/i.test(name)) return;
  if (name === 'key' || name === 'ref' || name === 'children') return;

  if (name === 'class' || name === 'className') {
    classes.clear();
    if (typeof val === 'string') {
      for (const token of val.split(/\s+/)) {
        if (token) classes.add(token);
      }
    }
    return;
  }

  if (name.startsWith('class:')) {
    const cls = name.slice(6);
    if (val) classes.add(cls);
    else classes.delete(cls);
    return;
  }

  if (name.startsWith('style:')) {
    const prop = toKebab(name.slice(6));
    const cssVal = formatCssScalar(val);
    if (cssVal !== '') styles.set(prop, cssVal);
    else styles.delete(prop);
    return;
  }

  if (name.startsWith('var:')) {
    const prop = '--' + name.slice(4);
    const cssVal = formatCssScalar(val);
    if (cssVal !== '') styles.set(prop, cssVal);
    else styles.delete(prop);
    return;
  }

  if (name === 'style') {
    styles.clear();
    if (val && typeof val === 'object') {
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        const prop = toKebab(k);
        const cssVal = formatCssScalar(v);
        if (cssVal !== '') styles.set(prop, cssVal);
        else styles.delete(prop);
      }
    } else if (typeof val === 'string') {
      parseStyleString(val, styles);
    }
    return;
  }

  if (name === 'bind:value' || name === 'bind:checked' || name === 'bind:open') {
    bindingSetter(name, val);
    const getter = Array.isArray(val) ? val[0] : val;
    const value = typeof getter === 'function' ? getter() : getter;
    const attr = name.slice(5);
    if (attr === 'value' && value != null && value !== '')
      extraAttrs.set(attr, `value="${escapeHtml(value)}"`);
    else if (attr !== 'value' && value) extraAttrs.set(attr, attr);
    else extraAttrs.delete(attr);
    return;
  }
  if (name.startsWith('aria-') && typeof val === 'boolean') {
    extraAttrs.set(name.toLowerCase(), `${name}="${String(val)}"`);
    return;
  }

  if (val === true) {
    extraAttrs.set(name.toLowerCase(), name);
  } else if (val !== false && val != null) {
    extraAttrs.set(name.toLowerCase(), `${name}="${escapeHtml(val)}"`);
  } else extraAttrs.delete(name.toLowerCase());
}

function hydrateTemplateAttrs(
  htmlStr: string,
  bindings: readonly { kind: 'attr' | 'spread' | 'node'; name?: string }[],
  values: readonly any[],
): string {
  if (!htmlStr.includes('data-blokd-a')) return htmlStr;

  return htmlStr.replace(
    /<([a-zA-Z][\w:-]*)((?:\s+(?:[^>"']|"[^"]*"|'[^']*')*?)?)\s*(\/?)>/g,
    (fullMatch, tag: string, rawAttrs: string, selfClose: string) => {
      if (!rawAttrs || !rawAttrs.includes('data-blokd-a')) return fullMatch;

      const classes = new Set<string>();
      const styles = new Map<string, string>();
      const extraAttrs = new Map<string, string>();
      // Walk static attributes and binding markers in source order. Keep the
      // original quoting and entity encoding for unmodified static attributes.
      for (const attr of rawAttrs.matchAll(
        /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
      )) {
        const name = attr[1];
        const marker = /^data-blokd-a(\d+)$/.exec(name);
        if (!marker) {
          const value = attr[2] ?? attr[3] ?? attr[4] ?? '';
          if (name === 'class') {
            classes.clear();
            for (const token of value.split(/\s+/)) if (token) classes.add(token);
          } else if (name === 'style') {
            styles.clear();
            parseStyleString(value, styles);
          } else extraAttrs.set(name.toLowerCase(), attr[0]);
          continue;
        }
        const idx = Number(marker[1]);
        const b = bindings[idx];
        const val = values[idx];
        if (!b) continue;
        if (b.kind === 'spread') {
          if (val && typeof val === 'object') {
            for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
              applyAttrEntry(k, v, classes, styles, extraAttrs);
            }
          }
        } else if (b.kind === 'attr' && b.name) {
          applyAttrEntry(b.name, val, classes, styles, extraAttrs);
        }
      }

      const parts: string[] = [];
      if (classes.size > 0) parts.push(`class="${escapeHtml([...classes].join(' '))}"`);
      if (styles.size > 0) {
        const cssText = [...styles.entries()].map(([k, v]) => `${k}:${v}`).join(';');
        parts.push(`style="${escapeHtml(cssText)}"`);
      }
      for (const attr of extraAttrs.values()) parts.push(attr);

      return `<${tag}${parts.length > 0 ? ' ' + parts.join(' ') : ''}${selfClose}>`;
    },
  );
}

import { routeContext } from './route-context.ts';
import { IslandValueError, encodeIslandValue } from './island-values.ts';

function serializeProps(
  props: Record<string, unknown> | undefined,
  context: Record<symbol, unknown>,
  opts: SSROptions,
): string {
  const route = context[routeContext.id];
  let attrs = route ? ` data-blokd-route="${escapeHtml(JSON.stringify(route))}"` : '';
  if (props && Object.keys(props).length) {
    const values = encodeIslandValue(props, (src) =>
      resolveIslandSrc(src, opts.manifest, opts.base),
    );
    attrs += ` data-blokd-values="${escapeHtml(JSON.stringify(values))}"`;
  }
  return attrs;
}

// A stateless client export can recreate lexical callbacks in its returned component tree.
// Plain HTML and descendants whose inputs are transportable keep their usual boundaries.
function needsClientOwner(view: View): boolean {
  if (!view || typeof view !== 'object') return false;
  if (Array.isArray(view)) return view.some(needsClientOwner);
  if (SLOT in view)
    return view[SLOT].bindings.some((b, i) => {
      const value = view.v[i];
      if (b.kind === 'node') return needsClientOwner(value);
      if (b.kind === 'spread')
        return (
          value &&
          Object.entries(value).some(([key, v]) => key.startsWith('on') && typeof v === 'function')
        );
      return (
        ((b.name.startsWith('on') || b.name === 'ref') && typeof value === 'function') ||
        b.name.startsWith('bind:')
      );
    });
  if (COMP in view) {
    if ((view[COMP] as any).__blokdBoundary) return false;
    if (!view.src && !(view[COMP] as any).__blokdOwnerSrc) return true;
    try {
      encodeIslandValue(view.p, (src) => src);
    } catch (error) {
      if (error instanceof IslandValueError) return true;
      throw error;
    }
  }
  return false;
}

/**
 * Supports both Blokd's `blokd-manifest.json` (`{ "/src/Counter.tsx": "/assets/Counter-HASH.js" }`)
 * and standard Vite/Rolldown `.vite/manifest.json` (`{ "src/Counter.tsx": { file: "assets/Counter-HASH.js" } }`).
 */
export type RevivalManifest = Record<string, string | { file: string }>;

export function resolveIslandSrc(src: string, manifest?: RevivalManifest, base = '/'): string {
  if (!manifest) return src;
  const hashIdx = src.indexOf('#');
  const rawUrl = hashIdx === -1 ? src : src.slice(0, hashIdx);
  const exportSuffix = hashIdx === -1 ? '' : src.slice(hashIdx);

  const normalizedLeading = rawUrl.startsWith('/') ? rawUrl : '/' + rawUrl;
  const normalizedBare = normalizedLeading.slice(1);
  const entry = manifest[rawUrl] ?? manifest[normalizedLeading] ?? manifest[normalizedBare];
  if (!entry) return src;

  const targetFile = typeof entry === 'string' ? entry : entry.file;
  const cleanBase = base.endsWith('/') ? base : base + '/';
  const resolvedUrl =
    targetFile.startsWith('/') || /^https?:\/\//.test(targetFile)
      ? targetFile
      : `${cleanBase}${targetFile.replace(/^\/+/, '')}`;
  return `${resolvedUrl}${exportSuffix}`;
}

export interface ReceiptCollector {
  record(entry: ClaimReceipt): string;
  emitInitialScript?(nonce?: string): string;
  emitStreamScript?(rid: string, entry: ClaimReceipt, nonce?: string): string;
  memoize?<T>(id: string, args: readonly unknown[], run: () => T | Promise<T>): T | Promise<T>;
}

export interface SSROptions {
  /** Automatically emit `<blokd-island>` wrappers & range anchors for exported generator components */
  revive?: boolean;
  /** Optional production manifest (`blokd-manifest.json` or Vite `.vite/manifest.json`) */
  manifest?: RevivalManifest;
  /** Public base URL prefix when resolving relative manifest entries (default: '/') */
  base?: string;
  /** Optional State Receipt collector (e.g. `@fierst/c7t` deduplicated receipt table) */
  receipts?: ReceiptCollector;
  /** @internal suppresses nested `<blokd-island>` wrappers inside an already-marked island */
  _inIsland?: boolean;
  /** @internal per-request tree-scoped Context prototype chain */
  _ctxMap?: Record<symbol, any> | null;
  /** @internal shared with nested renders after a streaming boundary resolves */
  _signal?: AbortSignal;
  /** @internal enclosing ErrorBoundary handler for deferred async stream rejections */
  _boundaryHandler?: {
    fallback: (err: unknown, reset: () => void) => View;
    onError?: (err: unknown) => void;
    ctx: Record<symbol, any>;
  };
}

function serializeStepError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    const out: Record<string, unknown> = { name: err.name, message: err.message };
    if ('status' in err && (err as any).status !== undefined) out.status = (err as any).status;
    if ('code' in err && (err as any).code !== undefined) out.code = (err as any).code;
    return out;
  }
  return { message: String(err) };
}

function isControlFlowSignal(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as any).__c7tControlFlow === true);
}

function resolveViewResult(val: unknown, props: any, localCtx: Record<symbol, any>): View {
  if (typeof val === 'function') {
    return _runWithContext(localCtx, () => (val as (p: any) => View)(props));
  }
  return (val as View) ?? null;
}

function formatReceiptAttr(
  steps: RecordedStepResult[],
  skipYields: number,
  opts: SSROptions,
): string {
  if (steps.length === 0 && skipYields === 0) return '';
  const entry: ClaimReceipt = skipYields > 0 ? { steps, skipYields } : { steps };
  if (opts.receipts) {
    const rid = opts.receipts.record(entry);
    return ` data-blokd-rid="${escapeHtml(rid)}"`;
  }
  return ` data-blokd-receipt="${escapeHtml(JSON.stringify(entry))}"`;
}

function makeSsrCtx(props: any, parentSignal?: AbortSignal) {
  const controller = new AbortController();
  const cleanups = new Set<() => unknown>();
  const abort = () => controller.abort();
  if (parentSignal?.aborted) abort();
  else parentSignal?.addEventListener('abort', abort, { once: true });
  let enteredAsyncLoop = false;
  return {
    signal: controller.signal,
    get enteredAsyncLoop() {
      return enteredAsyncLoop;
    },
    abort,
    refresh() {},
    afterRender() {},
    onCleanup(callback: () => unknown) {
      cleanups.add(callback);
    },
    dispose(waitForCleanup: boolean, cause?: unknown) {
      parentSignal?.removeEventListener('abort', abort);
      abort();
      const errors: unknown[] = [];
      const pending: Promise<void>[] = [];
      for (const cleanup of cleanups) {
        try {
          const result = cleanup();
          if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
            pending.push(
              Promise.resolve(result).then(
                () => {},
                (error) => {
                  if (waitForCleanup) errors.push(error);
                  else console.error('[Blokd SSR cleanup error]', error);
                },
              ),
            );
          }
        } catch (error) {
          errors.push(error);
        }
      }
      cleanups.clear();
      const finish = () => {
        if (!errors.length) return;
        const failure = new AggregateError(errors, 'SSR component cleanup failed', { cause });
        if (parentSignal?.aborted) console.error('[Blokd SSR cleanup error]', failure);
        else throw failure;
      };
      if (waitForCleanup && pending.length) return Promise.all(pending).then(finish);
      finish();
    },
    [Symbol.iterator]() {
      let used = false;
      return {
        next() {
          if (used) return { done: true, value: undefined };
          used = true;
          return { done: false, value: props };
        },
      };
    },
    [Symbol.asyncIterator]() {
      enteredAsyncLoop = true;
      let used = false;
      return {
        async next() {
          if (used) return { done: true, value: undefined };
          used = true;
          return { done: false, value: props };
        },
      };
    },
  };
}

function wrapSlotNode(idx: number, rendered: string, opts: SSROptions): string {
  // Inside a revived island, bracket dynamic node slots with `<!--blokd-s:i-->...<!--blokd:i-->`
  // so `claim()` preserves exact structural paths and adopts Text/Slot/Comp nodes in-place.
  if (opts.revive && opts._inIsland) {
    return `<!--blokd-s:${idx}-->${rendered}<!--blokd:${idx}-->`;
  }
  return rendered;
}

function templateParts<T extends string | Promise<string>>(
  view: SlotView,
  renderNode: (index: number) => T,
): (string | T)[] {
  const tpl = view[SLOT];
  const markup = hydrateTemplateAttrs(tpl.html, tpl.bindings, view.v);
  const parts: (string | T)[] = [];
  let offset = 0;
  for (const match of markup.matchAll(/<!--blokd:(\d+)-->/g)) {
    const index = Number(match[1]);
    if (tpl.bindings[index]?.kind !== 'node') continue;
    parts.push(markup.slice(offset, match.index), renderNode(index));
    offset = match.index + match[0].length;
  }
  parts.push(markup.slice(offset));
  return parts;
}

// =============================================================================
// 1. Synchronous SSR (`renderToString`)
// =============================================================================
export function renderToString(view: View, opts: SSROptions = {}): string {
  if (view == null || view === false || view === true) return '';
  if (Array.isArray(view))
    return view.map((item, i) => wrapSlotNode(i, renderToString(item, opts), opts)).join('');
  if (typeof view !== 'object') return escapeHtml(view);

  if (COMP in view) {
    const isBoundary = Boolean((view[COMP] as any).__blokdBoundary);
    let islandSrc = !isBoundary && opts.revive && !opts._inIsland ? view.src : undefined;
    const localCtx: Record<symbol, any> = Object.create(opts._ctxMap ?? null);
    const childOpts: SSROptions = {
      ...opts,
      _inIsland: isBoundary ? false : islandSrc ? true : opts._inIsland,
      _ctxMap: localCtx,
      _boundaryHandler:
        typeof view.p?.fallback === 'function'
          ? { fallback: view.p.fallback, onError: view.p.onError, ctx: localCtx }
          : opts._boundaryHandler,
    };

    const ctx = makeSsrCtx(view.p);
    const recordedSteps: RecordedStepResult[] = [];

    let renderFailure: unknown;
    let innerHtml = '';
    try {
      const res = _runWithContext(localCtx, () => view[COMP](view.p, ctx));
      if (isAsyncComponentResult(res)) {
        // Sync SSR cannot await async generators; clean up immediately
        ctx.abort();
        void Promise.resolve(res.return?.(undefined)).catch((error) =>
          console.error('[Blokd component cleanup error]', error),
        );
        innerHtml = '';
      } else if (isSyncComponentResult(res)) {
        try {
          let out = _runWithContext(localCtx, () => res.next(view.p));
          while (!out.done && isStepEffect(out.value)) {
            const desc = out.value[STEP];
            let stepVal: unknown;
            try {
              stepVal = opts.receipts?.memoize
                ? _runWithContext(localCtx, () =>
                    opts.receipts!.memoize!(desc.id, desc.args, () => desc.run(ctx.signal)),
                  )
                : _runWithContext(localCtx, () => desc.run(ctx.signal));
            } catch (stepErr) {
              if (isControlFlowSignal(stepErr)) throw stepErr;
              recordedSteps.push({ id: desc.id, error: serializeStepError(stepErr) });
              out = _runWithContext(localCtx, () => res.throw(stepErr));
              continue;
            }
            if (stepVal && typeof (stepVal as PromiseLike<unknown>).then === 'function') {
              throw new Error(
                `[Blokd SSR] Async step "${desc.id}" requires renderToStringAsync() or renderToStream().`,
              );
            }
            recordedSteps.push({ id: desc.id, value: stepVal });
            out = _runWithContext(localCtx, () => res.next(stepVal));
          }
          const finalView = resolveViewResult(out.value, view.p, localCtx);
          innerHtml = renderToString(finalView, childOpts);
        } finally {
          ctx.abort();
          if (typeof res.return === 'function') res.return(undefined);
        }
      } else {
        const finalView = resolveViewResult(res, view.p, localCtx);
        const ownerSrc = (view[COMP] as any).__blokdOwnerSrc;
        if (
          !isBoundary &&
          !childOpts._inIsland &&
          opts.revive &&
          ownerSrc &&
          (typeof res === 'function' || needsClientOwner(finalView))
        ) {
          islandSrc = ownerSrc;
          childOpts._inIsland = true;
        }
        innerHtml = renderToString(finalView, childOpts);
      }
    } catch (err) {
      renderFailure = err;
      if (!isControlFlowSignal(err) && typeof view.p?.fallback === 'function') {
        view.p.onError?.(err);
        innerHtml = renderToString(
          _runWithContext(localCtx, () => view.p.fallback(err, () => {})),
          childOpts,
        );
      } else {
        throw err;
      }
    } finally {
      void ctx.dispose(false, renderFailure);
    }

    if (islandSrc) {
      const resolvedSrc = resolveIslandSrc(islandSrc, opts.manifest, opts.base);
      const receiptAttr = formatReceiptAttr(recordedSteps, 0, opts);
      return `<blokd-island data-blokd-src="${escapeHtml(resolvedSrc)}"${serializeProps(view.p, localCtx, opts)}${receiptAttr}>${innerHtml}</blokd-island>`;
    }
    return innerHtml;
  }

  if (SLOT in view) {
    return templateParts(view, (i) => wrapSlotNode(i, renderToString(view.v[i], opts), opts)).join(
      '',
    );
  }

  return '';
}

// =============================================================================
// 2. Async SSR (`renderToStringAsync`) — Awaits `async function*` & `STEP`s
// =============================================================================
let alsReady = false;
let alsInitPromise: Promise<void> | null = null;

function ensureAsyncContextStorage(): Promise<void> {
  if (!alsInitPromise) {
    alsInitPromise = (async () => {
      try {
        const modId = 'node:async_hooks';
        const { AsyncLocalStorage } = (await import(/* @vite-ignore */ modId)) as {
          AsyncLocalStorage: new () => {
            getStore(): Record<symbol, any> | null | undefined;
            run<R>(store: Record<symbol, any> | null, fn: () => R): R;
          };
        };
        _setAsyncContextStorage(new AsyncLocalStorage());
      } catch {
        // Non-Node environments fall back to synchronous context scoping
      } finally {
        alsReady = true;
      }
    })();
  }
  return alsInitPromise;
}

async function runStepAsync(
  desc: { id: string; args: readonly unknown[]; run: (signal: AbortSignal) => unknown },
  signal: AbortSignal,
  localCtx: Record<symbol, any>,
  opts: SSROptions,
): Promise<unknown> {
  if (opts.receipts?.memoize) {
    return _runWithContext(localCtx, () =>
      opts.receipts!.memoize!(desc.id, desc.args, () => desc.run(signal)),
    );
  }
  return _runWithContext(localCtx, () => desc.run(signal));
}

export async function renderToStringAsync(view: View, opts: SSROptions = {}): Promise<string> {
  if (!alsReady) await ensureAsyncContextStorage();
  opts._signal?.throwIfAborted();
  if (view == null || view === false || view === true) return '';
  if (Array.isArray(view)) {
    const parts = await Promise.all(view.map((item) => renderToStringAsync(item, opts)));
    return parts.map((part, i) => wrapSlotNode(i, part, opts)).join('');
  }
  if (typeof view !== 'object') return escapeHtml(view);

  if (COMP in view) {
    const isBoundary = Boolean((view[COMP] as any).__blokdBoundary);
    let islandSrc = !isBoundary && opts.revive && !opts._inIsland ? view.src : undefined;
    const localCtx: Record<symbol, any> = Object.create(opts._ctxMap ?? null);
    const childOpts: SSROptions = {
      ...opts,
      _inIsland: isBoundary ? false : islandSrc ? true : opts._inIsland,
      _ctxMap: localCtx,
      _boundaryHandler:
        typeof view.p?.fallback === 'function'
          ? { fallback: view.p.fallback, onError: view.p.onError, ctx: localCtx }
          : opts._boundaryHandler,
    };

    const ctx = makeSsrCtx(view.p, opts._signal);
    const recordedSteps: RecordedStepResult[] = [];
    let yieldedViewCount = 0;

    let renderFailure: unknown;
    let innerHtml = '';
    try {
      const res = _runWithContext(localCtx, () => view[COMP](view.p, ctx));
      if (isAsyncComponentResult(res)) {
        let lastRaw: unknown = null;
        let send: any = view.p;
        let throwing = false;
        try {
          while (true) {
            ctx.signal.throwIfAborted();
            const out = await _runWithContext(localCtx, () =>
              throwing ? res.throw(send) : res.next(send),
            );
            throwing = false;
            send = view.p;
            if (out.done) {
              if (out.value !== undefined) {
                lastRaw = out.value;
                yieldedViewCount++;
              }
              break;
            }
            if (isStepEffect(out.value)) {
              const desc = out.value[STEP];
              try {
                const stepVal = await runStepAsync(desc, ctx.signal, localCtx, opts);
                recordedSteps.push({ id: desc.id, value: stepVal });
                send = stepVal;
              } catch (stepErr) {
                if (isControlFlowSignal(stepErr)) throw stepErr;
                recordedSteps.push({ id: desc.id, error: serializeStepError(stepErr) });
                send = stepErr;
                throwing = true;
              }
              continue;
            }
            lastRaw = out.value ?? null;
            yieldedViewCount++;
          }
          const finalView = resolveViewResult(lastRaw, view.p, localCtx);
          innerHtml = await renderToStringAsync(finalView, childOpts);
        } finally {
          ctx.abort();
          if (typeof res.return === 'function') await res.return(undefined);
        }
      } else if (isSyncComponentResult(res)) {
        try {
          let out = _runWithContext(localCtx, () => res.next(view.p));
          while (!out.done && isStepEffect(out.value)) {
            ctx.signal.throwIfAborted();
            const desc = out.value[STEP];
            try {
              const stepVal = await runStepAsync(desc, ctx.signal, localCtx, opts);
              recordedSteps.push({ id: desc.id, value: stepVal });
              out = _runWithContext(localCtx, () => res.next(stepVal));
            } catch (stepErr) {
              if (isControlFlowSignal(stepErr)) throw stepErr;
              recordedSteps.push({ id: desc.id, error: serializeStepError(stepErr) });
              out = _runWithContext(localCtx, () => res.throw(stepErr));
            }
          }
          const finalView = resolveViewResult(out.value, view.p, localCtx);
          yieldedViewCount = 1;
          innerHtml = await renderToStringAsync(finalView, childOpts);
        } finally {
          ctx.abort();
          if (typeof res.return === 'function') res.return(undefined);
        }
      } else {
        const finalView = resolveViewResult(res, view.p, localCtx);
        const ownerSrc = (view[COMP] as any).__blokdOwnerSrc;
        if (
          !isBoundary &&
          !childOpts._inIsland &&
          opts.revive &&
          ownerSrc &&
          (typeof res === 'function' || needsClientOwner(finalView))
        ) {
          islandSrc = ownerSrc;
          childOpts._inIsland = true;
        }
        innerHtml = await renderToStringAsync(finalView, childOpts);
      }
    } catch (err) {
      renderFailure = err;
      if (!isControlFlowSignal(err) && typeof view.p?.fallback === 'function') {
        view.p.onError?.(err);
        innerHtml = await renderToStringAsync(
          _runWithContext(localCtx, () => view.p.fallback(err, () => {})),
          childOpts,
        );
      } else {
        throw err;
      }
    } finally {
      await ctx.dispose(true, renderFailure);
    }

    if (islandSrc) {
      const resolvedSrc = resolveIslandSrc(islandSrc, opts.manifest, opts.base);
      const skipYields = yieldedViewCount > 1 ? yieldedViewCount - 1 : 0;
      const receiptAttr = formatReceiptAttr(recordedSteps, skipYields, opts);
      return `<blokd-island data-blokd-src="${escapeHtml(resolvedSrc)}"${serializeProps(view.p, localCtx, opts)}${receiptAttr}>${innerHtml}</blokd-island>`;
    }
    return innerHtml;
  }

  if (SLOT in view) {
    const parts = templateParts(view, async (i) =>
      wrapSlotNode(i, await renderToStringAsync(view.v[i], opts), opts),
    );
    return (await Promise.all(parts.map((part) => Promise.resolve(part)))).join('');
  }

  return '';
}

// =============================================================================
// 3. Document Helpers & Out-of-Order Streaming SSR (`renderToStream`)
// =============================================================================
export interface DocumentOptions {
  /** Per-response CSP nonce applied to framework-generated script elements. */
  nonce?: string;
  title?: string;
  lang?: string;
  head?: string;
  importmap?: Record<string, string>;
  /** Browser module exporting installRevival. Overrides the production manifest. */
  revivalUrl?: string;
  runtimeUrl?: string;
  /** `true` (default) always includes loader; `'auto'` omits loader script when 0 islands rendered; `false` disables islands. */
  revive?: boolean | 'auto';
  manifest?: RevivalManifest;
  base?: string;
  receipts?: ReceiptCollector;
}

function inlineJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function scriptNonce(nonce?: string) {
  return nonce === undefined ? '' : ` nonce="${escapeHtml(nonce)}"`;
}

function buildDocOpen(opts: DocumentOptions): string {
  const title = escapeHtml(opts.title ?? 'Blokd');
  const lang = escapeHtml(opts.lang ?? 'en');
  const importmapTag = opts.importmap
    ? `<script type="importmap"${scriptNonce(opts.nonce)}>${inlineJson({ imports: opts.importmap })}</script>`
    : '';
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${title}</title>${importmapTag}${opts.head ?? ''}</head><body><div id="app">`;
}

function buildReviveScript(opts: DocumentOptions): string {
  if (!(opts.revive ?? true)) return '';
  const loader =
    opts.revivalUrl ?? resolveIslandSrc('@fierst/blokd/revive', opts.manifest, opts.base);
  const runtime = opts.runtimeUrl ?? resolveIslandSrc('@fierst/blokd', opts.manifest, opts.base);
  return `<script type="module"${scriptNonce(opts.nonce)}>import{installRevival}from${inlineJson(loader)};installRevival(${inlineJson(runtime)});</script>`;
}

/** Render an Blokd view into a complete HTML5 document with automatic Lazy Revival. */
export function renderDocument(view: View, opts: DocumentOptions = {}): string {
  const reviveMode = opts.revive ?? true;
  const enableIslands = reviveMode !== false;
  const body = renderToString(view, {
    revive: enableIslands,
    manifest: opts.manifest,
    base: opts.base,
    receipts: opts.receipts,
  });
  const receiptScript = opts.receipts?.emitInitialScript?.(opts.nonce) ?? '';
  const shouldEmitLoader = reviveMode === 'auto' ? body.includes('<blokd-island') : enableIslands;
  const loaderScript = shouldEmitLoader ? buildReviveScript({ ...opts, revive: true }) : '';
  return `${buildDocOpen(opts)}${body}</div>${receiptScript}${loaderScript}</body></html>`;
}

/** Return a Web-Standard HTML Response (works in Cloudflare workerd or any Fetch-based server). */
export function htmlResponse(view: View, opts: DocumentOptions = {}, status = 200): Response {
  return new Response(renderDocument(view, opts), {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

interface StreamTracker {
  nonce?: string;
  signal: AbortSignal;
  nextId(): number;
  register(task: Promise<void>): void;
  emit(chunk: string): void;
}

function buildSwapChunk(
  id: number,
  finalHtml: string,
  nonce?: string,
  islandAttrPatch?: { attr: string; value: string; extraScript?: string },
): string {
  const patchJs = islandAttrPatch
    ? `var isl=b.closest("[data-blokd-src]");if(isl)isl.setAttribute(${inlineJson(islandAttrPatch.attr)},${inlineJson(islandAttrPatch.value)});`
    : '';
  return (
    `${islandAttrPatch?.extraScript ?? ''}` +
    `<template id="blokd-t-${id}">${finalHtml}</template>` +
    `<script${scriptNonce(nonce)}>(function(){var b=document.getElementById("blokd-b-${id}"),t=document.getElementById("blokd-t-${id}");` +
    `if(b&&t){${patchJs}b.replaceWith(t.content);t.remove();}var s=document.currentScript;if(s)s.remove();})()</script>`
  );
}

async function renderStreamNode(
  view: View,
  opts: SSROptions,
  tracker: StreamTracker,
): Promise<string> {
  if (!alsReady) await ensureAsyncContextStorage();
  tracker.signal.throwIfAborted();
  if (view == null || view === false || view === true) return '';
  if (Array.isArray(view)) {
    const parts = await Promise.all(view.map((item) => renderStreamNode(item, opts, tracker)));
    return parts.map((part, i) => wrapSlotNode(i, part, opts)).join('');
  }
  if (typeof view !== 'object') return escapeHtml(view);

  if (COMP in view) {
    const isBoundary = Boolean((view[COMP] as any).__blokdBoundary);
    let islandSrc = !isBoundary && opts.revive && !opts._inIsland ? view.src : undefined;
    const localCtx: Record<symbol, any> = Object.create(opts._ctxMap ?? null);
    const childOpts: SSROptions = {
      ...opts,
      _inIsland: isBoundary ? false : islandSrc ? true : opts._inIsland,
      _ctxMap: localCtx,
      _boundaryHandler:
        typeof view.p?.fallback === 'function'
          ? { fallback: view.p.fallback, onError: view.p.onError, ctx: localCtx }
          : opts._boundaryHandler,
    };

    const ctx = makeSsrCtx(view.p, tracker.signal);
    let deferredCleanup = false;
    let iterator: AsyncGenerator | undefined;
    const recordedSteps: RecordedStepResult[] = [];
    let inlineSkipYields = 0;

    let renderFailure: unknown;
    let innerHtml = '';
    try {
      const res = _runWithContext(localCtx, () => view[COMP](view.p, ctx));
      if (isAsyncComponentResult(res)) {
        iterator = res;
        let first = await _runWithContext(localCtx, () => res.next(view.p));
        while (!first.done && isStepEffect(first.value)) {
          ctx.signal.throwIfAborted();
          const desc = first.value[STEP];
          try {
            const stepVal = await runStepAsync(desc, ctx.signal, localCtx, opts);
            recordedSteps.push({ id: desc.id, value: stepVal });
            first = await _runWithContext(localCtx, () => res.next(stepVal));
          } catch (stepErr) {
            if (isControlFlowSignal(stepErr)) throw stepErr;
            recordedSteps.push({ id: desc.id, error: serializeStepError(stepErr) });
            first = await _runWithContext(localCtx, () => res.throw(stepErr));
          }
        }

        if (first.done || ctx.enteredAsyncLoop) {
          const finalView = resolveViewResult(first.value, view.p, localCtx);
          innerHtml = await renderStreamNode(finalView, childOpts, tracker);
        } else {
          // Pull the first yielded view immediately (loading skeleton) for fast TTFB
          const id = tracker.nextId();
          const fallbackHtml = await renderStreamNode(
            resolveViewResult(first.value, view.p, localCtx),
            childOpts,
            tracker,
          );
          innerHtml = `<blokd-b id="blokd-b-${id}">${fallbackHtml}</blokd-b>`;

          // Pump the remaining async yields out-of-order and stream swap script on completion
          deferredCleanup = true;
          const isOwnIsland = Boolean(islandSrc);
          const task = (async () => {
            const ABORTED = Symbol('blokd.stream.aborted');
            let abortedMidStep = false;
            let lastRaw: unknown = first.value;
            let yieldedCount = 1;
            let send: any = view.p;
            let throwing = false;
            try {
              while (!ctx.signal.aborted) {
                const nextStep = _runWithContext(localCtx, () =>
                  throwing ? res.throw(send) : res.next(send),
                );
                void nextStep.catch(() => {});
                const step = await new Promise<IteratorResult<any, any> | typeof ABORTED>(
                  (resolve, reject) => {
                    let settled = false;
                    const onAbort = () => {
                      queueMicrotask(() => {
                        if (!settled) {
                          settled = true;
                          resolve(ABORTED);
                        }
                      });
                    };
                    if (ctx.signal.aborted) onAbort();
                    else ctx.signal.addEventListener('abort', onAbort, { once: true });
                    nextStep.then(
                      (val) => {
                        if (!settled) {
                          settled = true;
                          ctx.signal.removeEventListener('abort', onAbort);
                          resolve(val);
                        }
                      },
                      (err) => {
                        if (!settled) {
                          settled = true;
                          ctx.signal.removeEventListener('abort', onAbort);
                          reject(err);
                        }
                      },
                    );
                  },
                );
                if (step === ABORTED) {
                  abortedMidStep = true;
                  break;
                }
                throwing = false;
                send = view.p;
                if (step.done) {
                  if (step.value !== undefined) {
                    lastRaw = step.value;
                    yieldedCount++;
                  }
                  break;
                }
                if (isStepEffect(step.value)) {
                  const desc = step.value[STEP];
                  try {
                    const stepVal = await runStepAsync(desc, ctx.signal, localCtx, opts);
                    recordedSteps.push({ id: desc.id, value: stepVal });
                    send = stepVal;
                  } catch (stepErr) {
                    if (isControlFlowSignal(stepErr)) throw stepErr;
                    recordedSteps.push({ id: desc.id, error: serializeStepError(stepErr) });
                    send = stepErr;
                    throwing = true;
                  }
                  continue;
                }
                lastRaw = step.value ?? null;
                yieldedCount++;
              }
              if (ctx.signal.aborted) return;
              const resolvedHtml = await renderToStringAsync(
                resolveViewResult(lastRaw, view.p, localCtx),
                childOpts,
              );
              let patch: { attr: string; value: string; extraScript?: string } | undefined;
              const skipYields = yieldedCount > 1 ? yieldedCount - 1 : 0;
              if (isOwnIsland && (recordedSteps.length > 0 || skipYields > 0)) {
                const entry: ClaimReceipt =
                  skipYields > 0 ? { steps: recordedSteps, skipYields } : { steps: recordedSteps };
                if (opts.receipts) {
                  const rid = opts.receipts.record(entry);
                  patch = {
                    attr: 'data-blokd-rid',
                    value: rid,
                    extraScript: opts.receipts.emitStreamScript?.(rid, entry, tracker.nonce),
                  };
                } else {
                  patch = {
                    attr: 'data-blokd-receipt',
                    value: JSON.stringify(entry),
                  };
                }
              }
              tracker.emit(buildSwapChunk(id, resolvedHtml, tracker.nonce, patch));
            } catch (err) {
              renderFailure = err;
              const ownFallback =
                typeof view.p?.fallback === 'function'
                  ? { fallback: view.p.fallback, onError: view.p.onError, ctx: localCtx }
                  : opts._boundaryHandler;
              if (!isControlFlowSignal(err) && ownFallback) {
                ownFallback.onError?.(err);
                const errHtml = await renderToStringAsync(
                  _runWithContext(ownFallback.ctx, () => ownFallback.fallback(err, () => {})),
                  childOpts,
                );
                tracker.emit(buildSwapChunk(id, errHtml, tracker.nonce));
              } else if (!ctx.signal.aborted) {
                throw err;
              }
            } finally {
              ctx.abort();
              try {
                if (abortedMidStep) {
                  if (typeof res.return === 'function') {
                    void Promise.resolve(res.return(undefined)).catch(() => {});
                  }
                } else {
                  await res.return?.(undefined);
                }
              } finally {
                await ctx.dispose(true, renderFailure);
              }
            }
          })();
          tracker.register(task);
        }
      } else if (isSyncComponentResult(res)) {
        try {
          let out = _runWithContext(localCtx, () => res.next(view.p));
          while (!out.done && isStepEffect(out.value)) {
            ctx.signal.throwIfAborted();
            const desc = out.value[STEP];
            try {
              const stepVal = await runStepAsync(desc, ctx.signal, localCtx, opts);
              recordedSteps.push({ id: desc.id, value: stepVal });
              out = _runWithContext(localCtx, () => res.next(stepVal));
            } catch (stepErr) {
              if (isControlFlowSignal(stepErr)) throw stepErr;
              recordedSteps.push({ id: desc.id, error: serializeStepError(stepErr) });
              out = _runWithContext(localCtx, () => res.throw(stepErr));
            }
          }
          const finalView = resolveViewResult(out.value, view.p, localCtx);
          innerHtml = await renderStreamNode(finalView, childOpts, tracker);
        } finally {
          ctx.abort();
          if (typeof res.return === 'function') res.return(undefined);
        }
      } else {
        const finalView = resolveViewResult(res, view.p, localCtx);
        const ownerSrc = (view[COMP] as any).__blokdOwnerSrc;
        if (
          !isBoundary &&
          !childOpts._inIsland &&
          opts.revive &&
          ownerSrc &&
          (typeof res === 'function' || needsClientOwner(finalView))
        ) {
          islandSrc = ownerSrc;
          childOpts._inIsland = true;
        }
        innerHtml = await renderStreamNode(finalView, childOpts, tracker);
      }
    } catch (err) {
      renderFailure = err;
      if (!isControlFlowSignal(err) && typeof view.p?.fallback === 'function') {
        view.p.onError?.(err);
        innerHtml = await renderStreamNode(
          _runWithContext(localCtx, () => view.p.fallback(err, () => {})),
          childOpts,
          tracker,
        );
      } else {
        throw err;
      }
    } finally {
      if (!deferredCleanup) {
        ctx.abort();
        try {
          await iterator?.return(undefined);
        } finally {
          await ctx.dispose(true, renderFailure);
        }
      }
    }

    if (islandSrc) {
      const resolvedSrc = resolveIslandSrc(islandSrc, opts.manifest, opts.base);
      const receiptAttr = deferredCleanup
        ? ''
        : formatReceiptAttr(recordedSteps, inlineSkipYields, opts);
      return `<blokd-island data-blokd-src="${escapeHtml(resolvedSrc)}"${serializeProps(view.p, localCtx, opts)}${receiptAttr}>${innerHtml}</blokd-island>`;
    }
    return innerHtml;
  }

  if (SLOT in view) {
    const parts = templateParts(view, async (i) =>
      wrapSlotNode(i, await renderStreamNode(view.v[i], opts, tracker), opts),
    );
    return (await Promise.all(parts.map((part) => Promise.resolve(part)))).join('');
  }

  return '';
}

/**
 * Out-of-order streaming HTML5 SSR (`ReadableStream<Uint8Array>`).
 * Sends the initial document shell + loading states of `async function*` components immediately,
 * then streams lightweight self-cleaning `<template>` + `<script>` swap chunks as each resolves.
 */
export function renderToStream(view: View, opts: DocumentOptions = {}): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const reviveMode = opts.revive ?? true;
  const enableIslands = reviveMode !== false;

  const lifetime = new AbortController();
  return new ReadableStream<Uint8Array>({
    cancel() {
      lifetime.abort();
    },
    async start(controller) {
      let seq = 0;
      const pending: Promise<void>[] = [];
      let shellSent = false;
      const earlyChunks: string[] = [];

      const tracker: StreamTracker = {
        nonce: opts.nonce,
        signal: lifetime.signal,
        nextId: () => ++seq,
        register: (task) => {
          void task.catch(() => {}); // Observed by Promise.all after shell emission.
          pending.push(task);
        },
        emit: (chunk) => {
          if (lifetime.signal.aborted) return;
          if (shellSent) controller.enqueue(encoder.encode(chunk));
          else earlyChunks.push(chunk);
        },
      };

      try {
        const body = await renderStreamNode(
          view,
          {
            revive: enableIslands,
            manifest: opts.manifest,
            base: opts.base,
            receipts: opts.receipts,
            _signal: lifetime.signal,
          },
          tracker,
        );
        if (lifetime.signal.aborted) return;
        const receiptScript = opts.receipts?.emitInitialScript?.(opts.nonce) ?? '';
        const hasEarlyIsland =
          body.includes('<blokd-island') || earlyChunks.some((c) => c.includes('<blokd-island'));
        const emitLoaderEarly =
          reviveMode === 'auto' ? hasEarlyIsland || pending.length > 0 : enableIslands;
        const loaderScript = emitLoaderEarly ? buildReviveScript({ ...opts, revive: true }) : '';
        controller.enqueue(
          encoder.encode(`${buildDocOpen(opts)}${body}</div>${receiptScript}${loaderScript}`),
        );

        shellSent = true;
        for (const chunk of earlyChunks) tracker.emit(chunk);
        earlyChunks.length = 0;

        // Drain all pending async boundaries (handles nested async boundaries too)
        while (pending.length > 0) {
          const batch = pending.splice(0, pending.length);
          await Promise.all(batch);
        }

        if (lifetime.signal.aborted) return;
        controller.enqueue(encoder.encode('</body></html>'));
        controller.close();
      } catch (err) {
        if (!lifetime.signal.aborted) controller.error(err);
        lifetime.abort();
      }
    },
  });
}

/** Return a Web-Standard streaming HTML Response for Cloudflare `workerd` or any Fetch server. */
export function streamResponse(view: View, opts: DocumentOptions = {}, status = 200): Response {
  return new Response(renderToStream(view, opts), {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
