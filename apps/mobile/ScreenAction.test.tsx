// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { act, useEffect, useImperativeHandle, type ReactNode, type Ref } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { Screen } from './src/signin/ui';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');

const mocks = vi.hoisted(() => ({ toEnd: vi.fn(), grow: undefined as undefined | (() => void) }));

vi.mock('react-native', () => ({
  KeyboardAvoidingView: ({ children, behavior }: { children: ReactNode; behavior?: string }) =>
    <div data-keyboard={behavior}>{children}</div>,
  Platform: { OS: 'ios' },
  ScrollView: ({ children, ref, onContentSizeChange }: {
    children: ReactNode; ref?: Ref<{ scrollToEnd: () => void }>; onContentSizeChange?: () => void;
  }) => {
    useImperativeHandle(ref, () => ({ scrollToEnd: mocks.toEnd }));
    useEffect(() => { mocks.grow = onContentSizeChange; });
    return <section>{children}</section>;
  },
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Pressable: () => null, Switch: () => null, Text: () => null, TextInput: () => null, useColorScheme: () => 'light',
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('./src/connectivity', () => ({ useOffline: () => false }));

let view: HTMLElement;
let root: ReturnType<typeof createRoot>;
const show = (node: ReactNode) => act(async () => root.render(node));
let mounts = 0;
function Content() {
  useEffect(() => { mounts += 1; }, []);
  return <p>Content</p>;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  mounts = 0;
  view = document.createElement('div');
  root = createRoot(view);
});
afterEach(() => act(async () => root.unmount()));

test('a screen without action is as before: no scroll, no bar', async () => {
  await show(<Screen><Content /></Screen>);
  expect(view.querySelector('section')).toBeNull();
  expect(view.querySelector('[data-keyboard]')).toBeNull();
});

test('the button stands under the scrolling content, above the keyboard', async () => {
  await show(<Screen action={<button>Go</button>}><Content /></Screen>);
  const frame = view.querySelector('[data-keyboard="padding"]')!;
  expect(view.querySelector('section')!.textContent).toBe('Content');
  expect(frame.querySelector('section + div > button')!.textContent).toBe('Go');
});

test('a page without a button right now has no bar, and is not mounted again', async () => {
  await show(<Screen action={null}><Content /></Screen>);
  expect(view.querySelector('section + div')).toBeNull();
  await show(<Screen action={<button>Go</button>}><Content /></Screen>);
  await show(<Screen action={null}><Content /></Screen>);
  expect(view.querySelector('section + div')).toBeNull();
  expect(mounts).toBe(1);
});

test('toEnd scrolls to the end when it turns true and when the content grows', async () => {
  await show(<Screen action={null}><Content /></Screen>);
  act(() => mocks.grow!());
  expect(mocks.toEnd).not.toHaveBeenCalled();
  await show(<Screen action={null} toEnd><Content /></Screen>);
  expect(mocks.toEnd).toHaveBeenCalledOnce();
  act(() => mocks.grow!());
  expect(mocks.toEnd).toHaveBeenCalledTimes(2);
});
