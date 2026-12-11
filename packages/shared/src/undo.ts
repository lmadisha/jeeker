import { REJECT_UNDO_SECONDS } from './constants';

type Pending<T> = { value: T; expiresAt: number };
type UndoEvent = 'undo' | 'tick' | 'flush';

/** Resolve against a deadline, so a throttled timer cannot extend the undo window. */
export function resolveUndo<T>(
  pending: Pending<T> | null,
  event: UndoEvent,
  now: number,
): { pending: Pending<T> | null; send: T | null } {
  if (!pending) return { pending: null, send: null };
  if (event === 'flush' || now >= pending.expiresAt) return { pending: null, send: pending.value };
  return { pending: event === 'undo' ? null : pending, send: null };
}

/** One pending action per screen. The screen flushes on navigation or layout changes. */
export function createUndoWindow<T extends object, Timer>(
  onChange: (pending: { value: T; seconds: number } | null) => void,
  send: (value: T) => void,
  { setTimeout, clearTimeout }: {
    setTimeout: (callback: () => void, delay: number) => Timer;
    clearTimeout: (timer: Timer) => void;
  },
) {
  let pending: Pending<T> | null = null;
  let timer: Timer | undefined;

  function apply(event: UndoEvent) {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const now = Date.now();
    const result = resolveUndo(pending, event, now);
    const undone = event === 'undo' && pending !== null && result.send === null;
    pending = result.pending;
    if (result.send) send(result.send);
    if (pending) {
      const remaining = pending.expiresAt - now;
      const seconds = Math.ceil(remaining / 1000);
      onChange({ value: pending.value, seconds });
      timer = setTimeout(() => apply('tick'), remaining - (seconds - 1) * 1000);
    } else {
      onChange(null);
    }
    return undone;
  }

  return {
    stage(value: T) {
      if (pending?.value === value) return;
      apply('flush');
      pending = { value, expiresAt: Date.now() + REJECT_UNDO_SECONDS * 1000 };
      apply('tick');
    },
    flush() {
      if (pending) apply('flush');
    },
    undo() {
      return pending !== null && apply('undo');
    },
  };
}
