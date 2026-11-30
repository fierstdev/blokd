# 03. Composable UI Flows with `yield*`

In traditional frameworks, interactive sub-flows—confirmation dialogs, multi-step onboarding wizards, inline editors, or step-up authentication—force you to scatter boolean flags (`isConfirmOpen`, `pendingId`, `stepIndex`) and callback props across your component.

Because Blokd components are native JavaScript generators, **`yield*` lets a sub-generator temporarily take over rendering and return a strongly typed value directly to its caller**—with 0 bytes of extra framework code.

---

## Example 1: Confirmation Dialog Returning `boolean`

```tsx
function* confirmDelete(title: string) {
  let choice: boolean | null = null;
  while (choice === null) {
    yield (
      <div class="confirm-box" role="alertdialog">
        <span>
          Delete <strong>{title}</strong>?
        </span>
        <button onClick={() => (choice = false)}>Cancel</button>
        <button class="danger" onClick={() => (choice = true)}>
          Delete
        </button>
      </div>
    );
  }
  return choice;
}

export function* TaskRow(
  props: { task: Task; onDelete: (id: string) => void },
  ctx: Ctx<typeof props>,
) {
  let asking = false;

  for (props of ctx) {
    if (asking) {
      // Hands UI control to confirmDelete(); resumes right here with true or false!
      const confirmed = yield* confirmDelete(props.task.title);
      asking = false;
      if (confirmed) {
        props.onDelete(props.task.id);
        return;
      }
    }

    yield (
      <li>
        <span>{props.task.title}</span>
        <button onClick={() => (asking = true)}>Delete</button>
      </li>
    );
  }
}
```

---

## Example 2: Multi-Step Checkout Wizard (Zero State-Machine Libraries)

```tsx
export function* CheckoutFlow() {
  const shipping = yield* ShippingStep();
  const payment = yield* PaymentStep(shipping);
  const confirmed = yield* ReviewStep(shipping, payment);

  if (!confirmed) {
    yield <p>Order cancelled.</p>;
    return;
  }

  yield <p>Order placed for {shipping.email}!</p>;
}
```

### Automatic Teardown Propagation

If `CheckoutFlow` unmounts while the user is halfway through `PaymentStep`, Blokd calls `gen.return()` on the outer generator. JavaScript automatically propagates that termination into `PaymentStep`'s `finally` block so timers, listeners, or locks are cleaned up cleanly.

## Choosing who advances a workflow

A synchronous component advances once per scheduled update. While `yield*` is active, the delegated generator receives the value passed to `.next()`. A prop update can advance the current step. Arguments captured when the step began retain their values. Key the workflow by record ID when switching records should discard an outstanding confirmation.

An async generator advances again as soon as its previous yield resolves. Use it for finite sequences such as loading, awaiting a request, and displaying a result. Keep click-driven loops in synchronous generators. In an async generator a loop that repeatedly yields while waiting for a click can prevent the browser from dispatching that click.

Exceptions thrown inside a delegated step propagate to the caller's `try/catch`. Unmount calls `.return()` on the outer generator and runs active nested `finally` blocks from the inside out. Use `ctx.signal` for work that supports cancellation and `ctx.refresh()` to request a render after other asynchronous work finishes.

The [profile editor](https://github.com/fierstdev/blokd/blob/main/playground/profile-editor.tsx) in the playground showcase demonstrates editing, confirmation with a native dialog, Escape, focus restoration, and retry after a failed save. Its confirmation returns a boolean inferred by TypeScript.

### Moving focus after a yield

Pass the component context into a delegated step to open a dialog once its controls and listeners are ready.

```tsx
function* confirm(ctx: Ctx) {
  let accepted: boolean | undefined;
  while (accepted === undefined) {
    yield (
      <dialog
        aria-label="Confirm change"
        ref={(dialog) => ctx.afterRender(() => dialog.showModal())}
        on:cancel={(event) => {
          event.preventDefault();
          accepted = false;
        }}
      >
        <button
          onClick={() => {
            accepted = false;
          }}
        >
          Cancel
        </button>
        <button
          onClick={() => {
            accepted = true;
          }}
        >
          Confirm
        </button>
      </dialog>
    );
  }
  return accepted;
}
```

`ctx.afterRender(callback)` runs once, in registration order, immediately after **this component's** next successful DOM patch. This includes mounting, updates, async yields, and claiming server HTML. Refs point to their elements and synchronous children have mounted by then. The container can be detached, and browser paint and pending async children have their own timing.

Registration alone does not schedule a render. A callback registered inside another callback waits for the next patch. Unmount, replacement of the generator execution, or a failed render discards pending work. Server rendering skips these callbacks. A thrown error or a returned promise rejection goes to the component's error boundary while the execution is active.

---

## Algebraic Data Checkpoints with `STEP` (`Symbol.for('blokd.step')`)

In addition to yielding UI views, a synchronous `function*` can `yield*` an algebraic **`STEP` checkpoint** (`{ [STEP]: { id, args, run } }`). This lets full-stack frameworks (such as `@fierst/c7t`) and custom data layers run asynchronous work during SSR while reviving on the client **synchronously in 0 microtasks** with zero re-fetching:

```tsx
import { STEP, type StepEffect } from '@fierst/blokd';

function fetchJSON<T>(url: string): Generator<StepEffect<T>, T, any> {
  return (function* () {
    return (yield {
      [STEP]: {
        id: `json:${url}`,
        args: [url],
        run: async () => (await fetch(url)).json() as Promise<T>,
      },
    }) as T;
  })();
}

export function* ProjectHeader(props: { id: string }) {
  // 1. SSR awaits run() and records a State Receipt on the <blokd-island>
  // 2. Client revival replays the recorded receipt in 0 ticks (zero network fetch!)
  // 3. Client SPA mount suspends cleanly until run() settles
  const project = yield* fetchJSON<{ title: string; stars: number }>(`/api/projects/${props.id}`);
  let starred = false;

  return () => (
    <header>
      <h2>{project.title}</h2>
      <button onClick={() => (starred = !starred)}>★ {project.stars + (starred ? 1 : 0)}</button>
    </header>
  );
}
```

During development (`import.meta.hot`), Blokd verifies that replayed `STEP` identifiers match the SSR receipt order and warns immediately if non-deterministic branching (`Math.random()`, `typeof window`) alters the checkpoint sequence before revival finishes.
