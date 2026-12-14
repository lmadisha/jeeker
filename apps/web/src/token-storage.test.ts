import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { clearToken, readSessionSlot, readToken, writeDeletionSession, writeToken } from './token-storage';

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

test('stores, reads and clears the token', () => {
  expect(readToken()).toBeNull();
  writeToken('abc');
  expect(readToken()).toBe('abc');
  clearToken();
  expect(readToken()).toBeNull();
});

test('survives blocked storage', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  });
  expect(readToken()).toBeNull();
  expect(() => writeToken('abc')).not.toThrow();
  expect(() => clearToken()).not.toThrow();
});

test('a stale ordinary sign-out preserves a confirmed deletion receipt', () => {
  writeToken('old-session');
  const receipt = 'jeeker-account-deletion:{"token":"old-session","key":"request-key"}';
  writeDeletionSession(receipt, readSessionSlot()!);
  clearToken('old-session');
  expect(readToken()).toBeNull();
  expect(readSessionSlot()).toBe(receipt);
  clearToken(receipt);
  expect(readToken()).toBeNull();
  expect(readSessionSlot()).toBeNull();
});

test('late deletion responses cannot replace or clear a newer browser session', () => {
  writeToken('new-session');
  expect(() => writeDeletionSession('cleanup-pending', 'confirmed-deletion')).toThrow();
  clearToken('confirmed-deletion');
  expect(readToken()).toBe('new-session');
});
