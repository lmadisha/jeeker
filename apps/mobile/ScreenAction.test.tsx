// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { act, useEffect, useImperativeHandle, type ReactNode, type Ref } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { Screen } from './src/signin/ui';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');

type Layout = (event: { nativeEvent: { layout: { height: number } } }) => void;
type Scroll = (event: { nativeEvent: { contentOffset: { y: number } } }) => void;
const mocks = vi.hoisted(() => ({
  os: 'ios',
  toEnd: vi.fn(),
  scrollTo: vi.fn(),
  field: null as null | { measureLayout: (page: unknown, done: (x: number, y: number, width: number, height: number) => void) => void },
  grow: undefined as undefined | (() => void),
  layout: undefined as undefined | Layout,
  scroll: undefined as undefined | Scroll,
  focus: undefined as undefined | (() => void),
}));

vi.mock('react-native', () => ({
  Platform: { get OS() { return mocks.os; } },
  ScrollView: ({ children, ref, onContentSizeChange, onLayout, onScroll, onFocus }: {
    children: ReactNode; ref?: Ref<object>; onContentSizeChange?: () => void; onLayout?: Layout; onScroll?: Scroll; onFocus?: () => void;
  }) => {
    useImperativeHandle(ref, () => ({ scrollToEnd: mocks.toEnd, scrollTo: mocks.scrollTo, getInnerViewRef: () => ({}) }));
    useEffect(() => { mocks.grow = onContentSizeChange; mocks.layout = onLayout; mocks.scroll = onScroll; mocks.focus = onFocus; });
    return <section>{children}</section>;
  },
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Pressable: () => null, Switch: () => null, Text: () => null, useColorScheme: () => 'light',
  TextInput: { State: { currentlyFocusedInput: () => mocks.field } },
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
  mocks.os = 'ios';
  mocks.field = null;
  mounts = 0;
  view = document.createElement('div');
  root = createRoot(view);
});
afterEach(() => act(async () => root.unmount()));

test('a screen without action is as before: no scroll, no bar', async () => {
  await show(<Screen><Content /></Screen>);
  expect(view.querySelector('section')).toBeNull();
});

test('the button stands under the scrolling content', async () => {
  await show(<Screen action={<button>Go</button>}><Content /></Screen>);
  expect(view.querySelector('section')!.textContent).toBe('Content');
  expect(view.querySelector('section + div > button')!.textContent).toBe('Go');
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

const focus = (height: number) => { mocks.field = { measureLayout: (_page, done) => done(0, 400, 0, height) }; };
const shrink = () => act(() => mocks.layout?.({ nativeEvent: { layout: { height: 300 } } }));

test.each([
  ['with action', <Screen action={null}><p /></Screen>],
  ['with scroll', <Screen scroll><p /></Screen>],
])('the active field moves above the keyboard, %s', async (_, screen) => {
  await show(screen);
  focus(100);
  shrink();
  expect(mocks.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 216 });
});

test('a field tapped while the keyboard is open moves too', async () => {
  await show(<Screen scroll><p /></Screen>);
  shrink();
  focus(100);
  act(() => mocks.focus?.());
  expect(mocks.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 216 });
});

test('a field that is active before the page has a size does not move it', async () => {
  await show(<Screen scroll><p /></Screen>);
  focus(100);
  act(() => mocks.focus?.());
  expect(mocks.scrollTo).not.toHaveBeenCalled();
});

test('a page that is scrolled far enough stays', async () => {
  await show(<Screen scroll><p /></Screen>);
  focus(100);
  for (const y of [216, 300]) {
    act(() => mocks.scroll!({ nativeEvent: { contentOffset: { y } } }));
    shrink();
  }
  expect(mocks.scrollTo).not.toHaveBeenCalled();
});

test('a field higher than the room shows its top', async () => {
  await show(<Screen scroll><p /></Screen>);
  focus(400);
  shrink();
  expect(mocks.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 400 });
});

test('no active field, no scroll', async () => {
  await show(<Screen scroll><p /></Screen>);
  shrink();
  expect(mocks.scrollTo).not.toHaveBeenCalled();
});

test('Android is left alone', async () => {
  mocks.os = 'android';
  await show(<Screen scroll><p /></Screen>);
  focus(100);
  shrink();
  expect(mocks.scrollTo).not.toHaveBeenCalled();
  expect(mocks.scroll).toBeUndefined();
  expect(mocks.focus).toBeUndefined();
});
