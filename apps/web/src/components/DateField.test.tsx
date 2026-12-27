// @vitest-environment jsdom

import { en } from '@jeeker/i18n';
import { fireEvent } from '@testing-library/dom';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { DateField } from './DateField';

const t = en.formControls;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onChange = vi.fn();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-27T12:00:00'));
  HTMLElement.prototype.scrollIntoView = () => {};
  onChange.mockClear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Harness({ initial = '', yearFirst = true, min = '1900-01-01', max = '2026-12-27' }) {
  const [value, setValue] = useState(initial);
  return <DateField label="Born" value={value} yearFirst={yearFirst} min={min} max={max}
    onChange={(next) => { onChange(next); setValue(next); }} />;
}
const render = (props: Parameters<typeof Harness>[0] = {}) => act(() => root.render(<Harness {...props} />));
const trigger = () => container.querySelector<HTMLButtonElement>('button[aria-haspopup]')!;
const open = () => act(() => trigger().click());
const options = () => [...container.querySelectorAll('[role=option]')].map((option) => option.textContent!.replace('✓', ''));
const choose = (label: string) => act(() => {
  [...container.querySelectorAll<HTMLElement>('[role=option]')]
    .find((option) => option.textContent!.replace('✓', '') === label)!.click();
});
const changeYear = (month: string) => container.querySelector<HTMLButtonElement>(
  `button[aria-label="${t.changeYear.replace('{month}', month)}"]`)!;
const focused = () => document.activeElement!.getAttribute('data-date');

test('an empty field asks for the year, then the month, then the day', () => {
  render();
  open();
  const search = container.querySelector<HTMLInputElement>(`input[aria-label="${t.searchYears}"]`)!;
  expect(document.activeElement).toBe(search);
  expect(container.querySelector(`[role=listbox][aria-label="${t.chooseYear}"]`)).not.toBeNull();
  expect(options()[0]).toBe('2026');
  expect(options().at(-1)).toBe('1900');
  expect(container.querySelector('[aria-selected=true]')).toBeNull();

  choose('2004');
  expect(document.activeElement).toBe(container.querySelector(`[role=listbox][aria-label="${t.chooseMonth}"]`));
  expect(options()).toHaveLength(12);
  expect(options()[0]).toBe('January 2004');

  choose('March 2004');
  // Today is the 27th, so the focus is on the 27th of the chosen month.
  expect(focused()).toBe('2004-03-27');
  expect(changeYear('March 2004').textContent).toBe('March 2004');
  expect(onChange).not.toHaveBeenCalled();

  act(() => container.querySelector<HTMLButtonElement>('button[data-date="2004-03-14"]')!.click());
  expect(onChange).toHaveBeenCalledExactlyOnceWith('2004-03-14');
  expect(trigger().textContent).toContain('14 March 2004');
  expect(trigger().textContent).not.toContain('Sunday');
  expect(document.activeElement).toBe(trigger());
});

test('the year list leaves out years and months outside the range', () => {
  render({ min: '2000-11-15', max: '2002-02-10' });
  open();
  expect(options()).toEqual(['2002', '2001', '2000']);
  choose('2000');
  expect(options()).toEqual(['November 2000', 'December 2000']);
  choose('November 2000');
  expect(focused()).toBe('2000-11-15');
});

test('a filled field opens on its day, and the month name opens the years again', () => {
  render({ initial: '2004-02-29' });
  open();
  expect(focused()).toBe('2004-02-29');
  act(() => changeYear('February 2004').click());
  expect(document.activeElement).toBe(container.querySelector(`input[aria-label="${t.searchYears}"]`));
  choose('2005');
  choose('February 2005');
  expect(focused()).toBe('2005-02-28');
  act(() => changeYear('February 2005').click());
  choose('2005');
  choose('February 2005');
  expect(focused()).toBe('2005-02-28');
  expect(onChange).not.toHaveBeenCalled();
});

test('brings the whole calendar into view after the month is chosen, and when a month has a row more', () => {
  render();
  open();
  choose('2004');
  const scrolled: (string | null)[] = [];
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) { scrolled.push(this.getAttribute('role')); };
  choose('April 2004');
  expect(container.querySelectorAll('[role=grid] > [role=row]')).toHaveLength(1 + 5);
  expect(scrolled).toEqual(['dialog']);
  act(() => container.querySelector<HTMLButtonElement>(`button[aria-label="${t.nextMonth}"]`)!.click());
  expect(container.querySelectorAll('[role=grid] > [role=row]')).toHaveLength(1 + 6);
  expect(scrolled).toEqual(['dialog', 'dialog']);
});

test.each(['year', 'month', 'day'])('Escape on the %s step closes and changes nothing', (step) => {
  render();
  open();
  if (step !== 'year') choose('2004');
  if (step === 'day') choose('March 2004');
  act(() => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }); });
  expect(container.querySelector('[role=dialog]')).toBeNull();
  expect(document.activeElement).toBe(trigger());
  expect(onChange).not.toHaveBeenCalled();
});

function searchYears(value: string) {
  const search = container.querySelector<HTMLInputElement>(`input[aria-label="${t.searchYears}"]`)!;
  act(() => { fireEvent.input(search, { target: { value } }); });
  return search;
}
/** False when the key's default, submitting the form around the field, was prevented. */
function press(element: Element, key: string) {
  let allowed = true;
  act(() => { allowed = fireEvent.keyDown(element, { key }); });
  return allowed;
}

test('typing a year leaves it alone in the list, and Enter goes on to its months', () => {
  render();
  open();
  const search = searchYears('2004');
  expect(options()).toEqual(['2004']);
  expect(press(search, 'Enter')).toBe(false);
  expect(options()[0]).toBe('January 2004');
  expect(onChange).not.toHaveBeenCalled();
});

test('an unknown year says so and Enter does nothing', () => {
  render();
  open();
  const search = searchYears('1800');
  expect(options()).toEqual([]);
  expect(container.querySelector('[role=status]')!.textContent).toBe(t.noMatches);
  expect(press(search, 'Enter')).toBe(false);
  expect(container.querySelector(`[role=listbox][aria-label="${t.chooseYear}"]`)).not.toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

test('Escape with text in the year search closes the picker', () => {
  render();
  open();
  press(searchYears('20'), 'Escape');
  expect(container.querySelector('[role=dialog]')).toBeNull();
  expect(document.activeElement).toBe(trigger());
  expect(onChange).not.toHaveBeenCalled();
});

test('a field without yearFirst opens on the calendar and has no year button', () => {
  render({ yearFirst: false, initial: '2004-03-14' });
  expect(trigger().textContent).toContain('Sunday 14 March 2004');
  open();
  expect(focused()).toBe('2004-03-14');
  expect(changeYear('March 2004')).toBeNull();
  expect(container.querySelector('[role=listbox]')).toBeNull();
});
