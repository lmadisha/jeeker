// @vitest-environment jsdom

import { fireEvent } from '@testing-library/dom';
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { Select, type SelectProps } from './Select';

const options = [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }];
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  HTMLElement.prototype.scrollIntoView = () => {};
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const onChange = vi.fn();
const view = (props: Partial<SelectProps> = {}): ReactElement =>
  <Select label="Letter" value="a" onChange={onChange} options={options} {...props} />;
const render = (props?: Partial<SelectProps>) => act(() => root.render(view(props)));
const trigger = () => container.querySelector<HTMLButtonElement>('button[aria-haspopup]')!;

test('a disabled picker cannot open and looks disabled', () => {
  render();
  const enabled = trigger().style.backgroundColor;
  render({ disabled: true });
  expect(trigger().disabled).toBe(true);
  expect(trigger().style.backgroundColor).not.toBe(enabled);
  act(() => { fireEvent.click(trigger()); });
  expect(container.querySelector('[role=listbox]')).toBeNull();
});

test('a picker that turns disabled while open closes without choosing', () => {
  onChange.mockClear();
  render();
  act(() => trigger().click());
  expect(container.querySelector('[role=listbox]')).not.toBeNull();
  render({ disabled: true });
  expect(container.querySelector('[role=listbox]')).toBeNull();
  expect(trigger().getAttribute('aria-expanded')).toBe('false');
  render();
  expect(container.querySelector('[role=listbox]')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

test('a picker that turns disabled keeps the focus at the field and opens again later', () => {
  onChange.mockClear();
  render();
  act(() => trigger().click());
  expect(document.activeElement!.getAttribute('role')).toBe('listbox');
  render({ disabled: true });
  expect(document.activeElement).toBe(trigger().parentElement);
  expect(onChange).not.toHaveBeenCalled();
  render();
  act(() => trigger().click());
  expect(container.querySelector('[role=listbox]')).not.toBeNull();
});

test('choosing the chosen option closes without a change', () => {
  onChange.mockClear();
  render();
  act(() => trigger().click());
  act(() => container.querySelector<HTMLElement>('[aria-selected=true]')!.click());
  expect(container.querySelector('[role=listbox]')).toBeNull();
  expect(document.activeElement).toBe(trigger());
  expect(onChange).not.toHaveBeenCalled();
});

test('brings the placed popup into view on opening, before the list scrolls to its row', () => {
  const scrolled: (string | null)[] = [];
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolled.push(this.classList.contains('jk-picker-popup') ? `popup ${this.style.left}` : this.getAttribute('role'));
  };
  render();
  act(() => trigger().click());
  // jsdom has no width, so a popup that was placed stands the margin to the left.
  expect(scrolled).toEqual(['popup -8px', 'option']);
  act(() => { window.dispatchEvent(new Event('resize')); });
  expect(scrolled).toHaveLength(2);
});

test('a disabled picker greys its value', () => {
  render();
  const value = () => trigger().querySelector('span')!.style.color;
  const enabled = value();
  render({ disabled: true });
  expect(value()).not.toBe(enabled);
});

test('hideLabel keeps the field and only speaks the label', () => {
  render();
  const border = trigger().style.border;
  render({ hideLabel: true });
  expect(container.querySelector('label')).toBeNull();
  expect(trigger().getAttribute('aria-label')).toBe('Letter, Alpha');
  expect(trigger().style.border).toBe(border);
  render({ hideLabel: true, hint: 'A hint' });
  expect(container.querySelector(`[id="${trigger().getAttribute('aria-describedby')}"]`)?.textContent).toBe('A hint');
  act(() => trigger().click());
  expect(container.querySelector<HTMLElement>('.jk-picker-popup')!.style.width).toBe('100%');
});

test('joins the description ids without empty values', () => {
  render();
  expect(trigger().hasAttribute('aria-describedby')).toBe(false);
  render({ describedBy: 'elsewhere' });
  expect(trigger().getAttribute('aria-describedby')).toBe('elsewhere');
  render({ describedBy: 'elsewhere', hint: 'A hint', error: 'Wrong' });
  const id = trigger().id;
  expect(trigger().getAttribute('aria-describedby')).toBe(`${id}-hint ${id}-error elsewhere`);
});

test('a boolean error marks the field invalid without a message of its own', () => {
  render({ error: true });
  expect(trigger().getAttribute('aria-invalid')).toBe('true');
  expect(container.querySelector('[role=alert]')).toBeNull();
  expect(trigger().hasAttribute('aria-describedby')).toBe(false);
});
