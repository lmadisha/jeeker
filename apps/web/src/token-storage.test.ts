import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { clearToken, readToken, writeToken } from './token-storage';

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
