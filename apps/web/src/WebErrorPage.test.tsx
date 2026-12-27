// @vitest-environment jsdom

import { existsSync } from 'node:fs';

import { en } from '@jeeker/i18n';
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import ErrorPage from '../app/error';
import { WebErrorPage } from './WebErrorPage';

const t = en.webError;

function check(view: ReactElement, run: (container: HTMLDivElement) => void) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(view));
    run(container);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
}

test('page not found shows the picture, the text and one link home', () => {
  check(<WebErrorPage />, (container) => {
    expect(container.querySelector('h1')!.textContent).toBe(t.notFoundTitle);
    expect(container.textContent).toContain(t.notFoundBody);
    expect(container.querySelector('img')!.getAttribute('src')).toBe('/logo-error.svg');
    expect(container.querySelector('img')!.getAttribute('alt')).toBe(t.logoAlt);
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/');
    expect(link.textContent).toBe(t.home);
    expect(link.className).toContain('jk-btn-primary');
    expect(container.querySelector('button')).toBeNull();
  });
});

test('a crash offers to try again, focuses the heading and hides what was thrown', () => {
  const retry = vi.fn();
  check(<ErrorPage error={new Error('secret boom')} retry={retry} />, (container) => {
    const heading = container.querySelector('h1')!;
    expect(heading.textContent).toBe(t.errorTitle);
    expect(document.activeElement).toBe(heading);
    expect(container.textContent).toContain(t.errorBody);
    expect(container.textContent).not.toContain('secret boom');
    const button = container.querySelector('button')!;
    expect(button.textContent).toBe(en.screenState.retry);
    act(() => button.click());
    expect(retry).toHaveBeenCalledOnce();
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/');
    expect(container.querySelector('a')!.className).not.toContain('jk-btn-primary');
  });
});

test('the picture is served by the web app', () => {
  expect(existsSync('apps/web/public/logo-error.svg')).toBe(true);
});
