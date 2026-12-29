// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { en } from '@jeeker/i18n';
import { act, useImperativeHandle, type ReactNode, type Ref } from 'react';
import { expect, test, vi } from 'vitest';

import ChatThread from './src/ChatThread';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');

type Scroll = { contentSize: { height: number }; contentOffset: { y: number }; layoutMeasurement: { height: number } };
type List = { onLayout?: () => void; onContentSizeChange?: () => void; onScroll: (event: { nativeEvent: Scroll }) => void };

const mocks = vi.hoisted(() => ({
  keyboard: {} as Record<string, () => void>, list: {} as List, scrollToEnd: vi.fn(), setState: vi.fn<(state: object) => void>(),
}));

vi.mock('expo-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <nav>{children}</nav>,
  useLocalSearchParams: () => ({ applicationId: 'application' }),
}));
vi.mock('react-native', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const addListener = (event: string, listener: () => void) => {
    mocks.keyboard[event] = listener;
    return { remove: () => { delete mocks.keyboard[event]; } };
  };
  const ScrollView = ({ children, ref, ...list }: List & { children?: ReactNode; ref?: Ref<object> }) => {
    useImperativeHandle(ref, () => ({ scrollToEnd: mocks.scrollToEnd }));
    mocks.list = list;
    return <div>{children}</div>;
  };
  return { Keyboard: { addListener }, Pressable: Box, ScrollView, Text: Box, View: Box };
});
vi.mock('@jeeker/api-client', () => ({
  openChatThread: (_client: object, _id: string, setState: (state: object) => void) => {
    mocks.setState = setState;
    return { accept: () => {}, refresh: () => {}, retry: () => {}, send: () => true };
  },
  watchChat: () => () => {},
}));
vi.mock('./src/components/ScreenState', () => ({ LoadingState: () => null }));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/NotVerified', () => ({ NotVerified: () => null }));
vi.mock('./src/offline-writes', () => ({ useQueueSnapshot: () => ({ waiting: [], sent: [], refused: [] }) }));
vi.mock('./src/ReportOrBlock', () => ({ ReportLink: () => <a href="/report">Report</a> }));
vi.mock('./src/session', () => ({ useSession: () => ({ token: 'session' }) }));
vi.mock('./src/useChatVisible', () => ({ useChatVisible: () => true }));
vi.mock('./src/signin/ui', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Body: Box, ErrorText: Box, Screen: Box,
    Button: ({ label }: { label: string }) => <button>{label}</button>,
    Field: ({ label }: { label: string }) => <textarea aria-label={label} />,
    Title: ({ children }: { children: string }) => <h1>{children}</h1>,
    useTheme: () => ({ colours: {} }),
  };
});

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

async function mount() {
  const view = document.createElement('div');
  const root = createRoot(view);
  await act(async () => root.render(<ChatThread />));
  await act(async () => mocks.setState({ me: 'me', otherId: 'other', messages: [], writable: true }));
  return { view, root };
}

// The offline bar and a message of several lines would otherwise push Send behind the keyboard.
test('on the iPhone the heading and Report give way while the keyboard is open', async () => {
  const { view, root } = await mount();
  const heading = () => view.querySelectorAll('h1, a').length;
  // Android sends neither of these events, so there the page stays as it is.
  expect(Object.keys(mocks.keyboard)).toEqual(['keyboardWillShow', 'keyboardWillHide']);
  expect(heading()).toBe(2);
  await act(async () => mocks.keyboard.keyboardWillShow!());
  expect(heading()).toBe(0);
  expect(view.textContent).toBe(en.chat.messages + en.chat.emptyThread + en.chat.send);
  await act(async () => mocks.keyboard.keyboardWillHide!());
  expect(heading()).toBe(2);
  await act(async () => root.unmount());
  expect(mocks.keyboard).toEqual({});
});

test('the newest message stays in view when it arrives or the keyboard opens, unless the reader scrolled up', async () => {
  await mount();
  const frame = () => new Promise(requestAnimationFrame);
  const scrollTo = (y: number) =>
    mocks.list.onScroll({ nativeEvent: { contentSize: { height: 900 }, contentOffset: { y }, layoutMeasurement: { height: 400 } } });
  scrollTo(500);
  mocks.list.onLayout!();
  // Android runs a scroll before the new height, so the page has to wait for it.
  expect(mocks.scrollToEnd).not.toHaveBeenCalled();
  await frame();
  expect(mocks.scrollToEnd).toHaveBeenCalledExactlyOnceWith({ animated: false });
  mocks.list.onContentSizeChange!();
  await frame();
  expect(mocks.scrollToEnd).toHaveBeenLastCalledWith({ animated: true });
  scrollTo(100);
  mocks.list.onLayout!();
  mocks.list.onContentSizeChange!();
  await frame();
  expect(mocks.scrollToEnd).toHaveBeenCalledTimes(2);
});
