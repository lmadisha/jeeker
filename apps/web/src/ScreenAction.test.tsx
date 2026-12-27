// @vitest-environment jsdom

import { size } from '@jeeker/design-tokens';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import { ErrorText, Screen } from './signin/ui';

const page = (node: React.ReactNode) => {
  const screen = document.createElement('div');
  screen.innerHTML = renderToStaticMarkup(node);
  return screen.firstElementChild as HTMLElement;
};

test('a screen without a button or a summary is as before', () => {
  const main = page(<Screen><p>Content</p></Screen>);
  expect(main.getAttribute('class')).toBeNull();
  expect(main.children).toHaveLength(1);
  expect(main.style.padding).toBe(`${size.screenMargin}px`);
  expect(main.style.display).toBe('flex');
  expect((main.firstElementChild as HTMLElement).style.maxWidth).toBe(`${size.formMax}px`);
});

test('the button and the summary come after the content, once', () => {
  const main = page(<Screen action={<button>Go</button>} summary={<p>Price</p>}><p>Content</p></Screen>);
  expect(main.classList).toContain('jk-screen-action');
  expect(main.textContent).toBe('ContentPriceGo');
  expect(main.querySelectorAll('button')).toHaveLength(1);
});

test('the content is not mounted again when the button goes away', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const view = document.createElement('div');
  const root = createRoot(view);
  await act(async () => root.render(<Screen action={<button>Go</button>}><input /></Screen>));
  const input = view.querySelector('input');
  await act(async () => root.render(<Screen><input /></Screen>));
  expect(view.querySelector('input')).toBe(input);
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

test('an error that is asked to reveal scrolls into view without taking the focus', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const view = document.createElement('div');
  document.body.append(view);
  const root = createRoot(view);
  await act(async () => root.render(<ErrorText>Old</ErrorText>));
  expect(scroll).not.toHaveBeenCalled();
  await act(async () => root.render(<ErrorText reveal>Failed</ErrorText>));
  expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
  expect(document.activeElement).toBe(document.body);
  // The next try hides nothing: the same text comes into view again when that try fails too.
  await act(async () => root.render(<ErrorText reveal={false}>Failed</ErrorText>));
  await act(async () => root.render(<ErrorText reveal>Failed</ErrorText>));
  expect(scroll).toHaveBeenCalledTimes(2);
  await act(async () => root.unmount());
  view.remove();
  vi.unstubAllGlobals();
});
