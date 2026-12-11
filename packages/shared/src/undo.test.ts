import { expect, test } from 'vitest';

import { createUndoWindow, resolveUndo } from './undo';

const pending = { value: 'applicant', expiresAt: 5000 };
const empty = { pending: null, send: null };

test('undo before expiry clears the pending rejection without sending it', () => {
  const result = resolveUndo(pending, 'undo', 4999);
  expect(result).toEqual(empty);
  expect(resolveUndo(result.pending, 'tick', 5000)).toEqual(empty);
});

test.each([['tick', 5000], ['flush', 1000], ['undo', 5000]] as const)(
  '%s at %i ms sends the pending rejection exactly once',
  (event, now) => {
    const result = resolveUndo(pending, event, now);
    expect(result).toEqual({ pending: null, send: 'applicant' });
    expect(resolveUndo(result.pending, 'flush', 5000)).toEqual(empty);
  },
);

test('schedules browser timers without binding them to the timer options', () => {
  const undoWindow = createUndoWindow(() => {}, () => {}, {
    setTimeout(this: unknown) {
      expect(this).toBeUndefined();
      return 1;
    },
    clearTimeout(this: unknown) {
      expect(this).toBeUndefined();
    },
  });
  undoWindow.stage({ id: 'applicant' });
  undoWindow.flush();
});
