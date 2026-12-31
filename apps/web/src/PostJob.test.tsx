import { en } from '@jeeker/i18n';
import { jobLocalTime, localDateValue, localToIso, MAX_JOB_AREA_LENGTH, offsetCalendarDay, type JobDetail } from '@jeeker/shared';
import { isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';

import { DateField } from './components/DateField';
import { Select } from './components/Select';
import { PostJobForm, PriceStep } from './PostJob';

const noop = () => {};

test('the price step shows the worker amount, the 15% fee and the total, from cents', () => {
  const html = renderToStaticMarkup(<PriceStep price="250" workers="2" limit="" onPrice={noop} onWorkers={noop} onLimit={noop} />);
  expect(html).toContain(en.postJob.fee);
  expect(html).toMatch(/R250(?![.,]?\d)/);
  expect(html).toContain('R37.50');
  expect(html).toContain('R287.50');
});

test('the fee rounds half up and a price that is not a valid amount shows no total', () => {
  expect(renderToStaticMarkup(<PriceStep price="0.10" workers="1" limit="" onPrice={noop} onWorkers={noop} onLimit={noop} />)).toContain('R0.02');
  const bad = renderToStaticMarkup(<PriceStep price="abc" workers="1" limit="" onPrice={noop} onWorkers={noop} onLimit={noop} />);
  expect(bad).not.toContain(en.postJob.total);
});

test('the first step starts with loading placeholders, themed, and a disabled Next', () => {
  const html = renderToStaticMarkup(<PostJobForm client={{ baseUrl: '', getToken: () => null }} onDone={noop} />);
  expect(html).toContain(en.postJob.categoryTitle);
  expect(html).toContain('aria-busy="true"');
  expect(html).toContain('light-dark(');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Next<\/button>/);
});

test.each([
  { name: 'posts using a calendar date, a half-hour slot, a typed amount and the workers stepper (refused first: false)', refused: false },
  { name: 'posts using a calendar date, a half-hour slot, a typed amount and the workers stepper (refused first: true)', refused: true },
  { name: 'Next refuses a limit below the workers needed, stays on the price and sends nothing', refused: false, belowWorkers: true },
])('$name', async ({ refused, belowWorkers }) => {
  const t = en.postJob;
  const category = { id: 'event', name: 'Event setup', needs_review: false };
  let refuse = refused;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/categories')) return Response.json({ categories: [category] });
    if (refuse) {
      refuse = false;
      return new Response('', { status: 429 });
    }
    const input = JSON.parse(String(init?.body));
    return Response.json({ ...input, id: 'job', status: 'open' }, { status: 201 });
  });
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: (resolve: (value: unknown) => void) => resolve({ coords: { latitude: -26, longitude: 28 } }) } });
  const date = offsetCalendarDay(localDateValue(), 1);
  const form = mount(<PostJobForm client={{ baseUrl: '', getToken: () => 'fixture', fetch: fetcher }} onDone={noop} />);

  await vi.waitFor(() => form.find('role', 'radio'));
  form.click('role', 'radio');
  form.find('tag', 'form').onSubmit!({ preventDefault: noop });
  form.type('tag', 'input', 'Set out tables');
  form.type('tag', 'textarea', 'Set out ten tables');
  form.type('autoComplete', 'street-address', 'Example address');
  form.type('maxLength', MAX_JOB_AREA_LENGTH, 'Gardens');
  form.click('children', t.useLocation);
  form.click('aria-haspopup', 'dialog');
  if (!form.nodes().some((node) => node['data-date'] === date)) form.click('aria-label', en.formControls.nextMonth);
  form.click('data-date', date);
  form.click('aria-haspopup', 'listbox');
  form.find('role', 'option', (node) => Array.isArray(node.children) && node.children.includes('08:30')).onClick!();
  form.find('tag', 'form').onSubmit!({ preventDefault: noop });

  form.type('inputMode', 'decimal', '250.50');
  form.type('inputMode', 'decimal', '250.50x');
  form.click('aria-label', en.formControls.increase.replace('{label}', t.workersNeeded));
  expect(form.find('inputMode', 'decimal').value).toBe('250.50');
  expect(form.find('tag', 'output').children).toBe(2);
  if (belowWorkers) {
    form.type('inputMode', 'numeric', '1');
    form.find('tag', 'form').onSubmit!({ preventDefault: noop });
    expect(form.nodes().filter(({ children }) => Array.isArray(children) &&
      children.includes('Enter at least the number of workers you need, or leave it empty.'))).toHaveLength(1);
    expect(form.find('inputMode', 'decimal').value).toBe('250.50');
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/v1/categories']);
    form.type('inputMode', 'numeric', '2');
    form.find('tag', 'form').onSubmit!({ preventDefault: noop });
    expect(form.find('children', t.summaryTitle)).toBeTruthy();
    return;
  }
  if (!refused) form.type('inputMode', 'numeric', '20');
  form.find('tag', 'form').onSubmit!({ preventDefault: noop });
  const summary = form.nodes().filter(({ tag }) => tag === 'dt' || tag === 'dd');
  if (refused) expect(summary.some(({ children }) => children === 'Applicant limit')).toBe(false);
  else {
    const index = summary.findIndex(({ tag, children }) => tag === 'dt' && children === 'Applicant limit');
    expect(index).toBeGreaterThanOrEqual(0);
    expect(summary[index + 1]).toMatchObject({ tag: 'dd', children: '20' });
  }
  form.find('tag', 'form').onSubmit!({ preventDefault: noop });
  if (refused) {
    await vi.waitFor(() => expect(form.nodes().some(({ children }) =>
      Array.isArray(children) && children.includes(en.errors.rate_limited))).toBe(true));
    // Still on the summary, with what was typed.
    expect(form.find('children', 'Set out tables').tag).toBe('dd');
    expect(form.find('children', 'Example address').tag).toBe('dd');
    form.find('tag', 'form').onSubmit!({ preventDefault: noop });
  }
  await vi.waitFor(() => form.find('children', t.postedTitle));
  if (refused) {
    const [first, second] = fetcher.mock.calls.slice(1).map(([, init]) => init);
    expect(second).toEqual(first);
  }
  const request = fetcher.mock.calls.at(-1)?.[1];
  expect(JSON.parse(String(request?.body))).toEqual({
    category_id: category.id, title: 'Set out tables', description: 'Set out ten tables',
    starts_at: localToIso(date, '08:30'), location: { lat: -26, lng: 28 }, address: 'Example address', area: 'Gardens',
    price_cents: 25050, currency: 'ZAR', workers_needed: 2, applicant_cap: refused ? null : 20,
  });
});

test('DateField disables days before min and closes on Escape, returning focus to the trigger', () => {
  vi.setSystemTime(new Date(2026, 11, 8, 12));
  const changed = vi.fn();
  const field = mount(<DateField label="Date" value="" min="2026-12-08" onChange={changed} />);
  field.click('aria-haspopup', 'dialog');
  expect(field.find('aria-label', en.formControls.previousMonth).disabled).toBe(true);
  expect(field.find('data-date', '2026-12-07').disabled).toBe(true);
  expect(field.find('data-date', '2026-12-08').disabled).toBe(false);
  field.click('data-date', '2026-12-07');
  expect(changed).not.toHaveBeenCalled();

  const focus = vi.fn();
  field.find('aria-haspopup', 'dialog').ref!.current = { focus };
  field.key('tag', 'div', 'Escape', (node) => typeof node.onKeyDown === 'function');
  expect(field.find('aria-haspopup', 'dialog')['aria-expanded']).toBe(false);
  expect(focus).toHaveBeenCalledOnce();
});

test('Select opens on the chosen row and chooses a different option by keyboard', () => {
  const changed = vi.fn();
  const field = mount(<Select label="Options" value="b" onChange={changed}
    options={[{ value: 'a', label: 'First' }, { value: 'b', label: 'Second' }, { value: 'c', label: 'Third' }]} />);
  field.click('aria-haspopup', 'listbox');
  expect(field.find('role', 'listbox')['aria-activedescendant']).toMatch(/-1$/);
  field.key('role', 'listbox', 'ArrowDown');
  field.key('role', 'listbox', 'Enter');
  expect(changed).toHaveBeenCalledWith('c');
  expect(field.find('aria-haspopup', 'listbox')['aria-expanded']).toBe(false);
});

function editWithAddress(fetcher: (url: string, init?: RequestInit) => Promise<Response>, onSaved: () => void = noop, applicant_cap?: number) {
  const job = {
    id: 'job', category_id: 'event', category_name: 'Event setup', title: 'Set out tables', description: 'Fixture description',
    starts_at: '2030-01-01T08:00:00Z', location: { lat: -26, lng: 28 }, address: '12 Main Road',
    price_cents: 25000, currency: 'ZAR' as const, workers_needed: 2, status: 'open' as const,
    created_at: '2026-12-08T00:00:00Z', applicant_count: 0, has_booking: false, area: 'Gardens',
    ...(applicant_cap === undefined ? {} : { applicant_cap }),
  };
  const form = mount(<PostJobForm client={{ baseUrl: '', getToken: () => 'fixture', fetch: fetcher }} onDone={noop}
    editing={{ job, onSaved, onUnavailable: noop }} />);
  // The error line holds its sign and its text as two children.
  const alert = (message: string) =>
    form.find('role', 'alert', (node) => Array.isArray(node.children) && node.children.includes(message));
  return { form, alert, next: () => form.find('tag', 'form').onSubmit!({ preventDefault: noop }) };
}

test('Next refuses the address in the title, stays on the details and sends nothing', () => {
  const fetcher = vi.fn(async () => Response.json({}));
  const { form, alert, next } = editWithAddress(fetcher);
  form.type('tag', 'input', 'Paint at 12 Main Road');
  next();
  expect(alert(en.postJob.addressInText.title)).toBeTruthy();
  expect(form.find('maxLength', MAX_JOB_AREA_LENGTH)).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
  form.type('tag', 'input', 'Paint a wall');
  next();
  expect(form.find('inputMode', 'decimal')).toBeTruthy();
});

test('an address_in_text answer brings the client back to the details, and the corrected text is saved', async () => {
  const error = { code: 'validation_failed', message: 'Check the details and try again.', details: { field: 'description', reason: 'address_in_text' } };
  const sent: unknown[] = [];
  const saved = vi.fn();
  const { form, alert, next } = editWithAddress(async (_url, init) => {
    sent.push(JSON.parse(String(init?.body)));
    return sent.length === 1 ? Response.json({ error }, { status: 422 }) : Response.json({});
  }, saved);
  form.type('tag', 'input', 'Paint a wall');
  next();
  next();
  await vi.waitFor(() => alert(en.postJob.addressInText.description));
  expect(form.find('maxLength', MAX_JOB_AREA_LENGTH)).toBeTruthy();
  form.type('tag', 'textarea', 'Two coats of paint');
  next();
  next();
  await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(sent).toEqual([{ title: 'Paint a wall' }, { title: 'Paint a wall', description: 'Two coats of paint' }]);
});

test('an edit shows the saved limit, sends null when it is emptied, and leaves it out when it is untouched', async () => {
  const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => Response.json({}));
  const saved = vi.fn();
  const clearing = editWithAddress(fetcher, saved, 20);
  clearing.next();
  expect(clearing.form.find('inputMode', 'numeric').value).toBe('20');
  clearing.form.type('inputMode', 'numeric', '');
  clearing.next();
  await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(fetcher.mock.calls[0]?.[1]?.method).toBe('PATCH');
  expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ applicant_cap: null });

  const renaming = editWithAddress(fetcher, saved, 20);
  renaming.form.type('tag', 'input', 'Move chairs');
  renaming.next();
  renaming.next();
  await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({ title: 'Move chairs' });
});

test('the limit takes at most nine digits, so that a pasted number can never become no limit', () => {
  const { form, next } = editWithAddress(vi.fn());
  next();
  form.type('inputMode', 'numeric', '20');
  form.type('inputMode', 'numeric', '9'.repeat(400));
  expect(form.find('inputMode', 'numeric').value).toBe('20');
});

// Run component event handlers in the Node test suite without adding a DOM dependency.
// Browser focus, scrolling and native event dispatch are covered by the walkthrough.
type ElementProps = {
  children?: ReactNode;
  onClick?: () => void;
  onChange?: (event: { target: { value: string } }) => void;
  onKeyDown?: (event: { key: string; preventDefault: () => void; stopPropagation: () => void }) => void;
  onSubmit?: (event: { preventDefault: () => void }) => void;
  ref?: { current: unknown };
  [name: string]: unknown;
};
type ComponentHooks = { path: string; offset: number; slots: unknown[]; effects: (() => void)[] };
let hooks: ComponentHooks | undefined;

vi.mock('react', async (load) => {
  const react = await load<typeof import('react')>();
  return {
    ...react,
    useSyncExternalStore: <T,>(
      subscribe: (listener: () => void) => () => void,
      snapshot: () => T,
      serverSnapshot?: () => T,
    ) => hooks && serverSnapshot ? serverSnapshot() : react.useSyncExternalStore(subscribe, snapshot, serverSnapshot),
    useState: <T,>(initial: T | (() => T)) => {
      if (!hooks) return react.useState(initial);
      const { slots } = hooks;
      const index = hooks.offset++;
      if (!(index in slots)) slots[index] = initial instanceof Function ? initial() : initial;
      return [slots[index], (update: T | ((previous: T) => T)) => {
        slots[index] = update instanceof Function ? update(slots[index] as T) : update;
      }];
    },
    useRef: (initial: unknown) => {
      if (!hooks) return react.useRef(initial);
      return hooks.slots[hooks.offset++] ??= { current: initial };
    },
    useId: () => hooks ? `${hooks.path}-${hooks.offset++}` : react.useId(),
    useLayoutEffect: () => {},
    useEffect: (effect: () => void, deps: unknown[]) => {
      if (!hooks) return react.useEffect(effect, deps);
      const index = hooks.offset++;
      const previous = hooks.slots[index] as unknown[] | undefined;
      if (!previous || deps.some((dep, position) => !Object.is(dep, previous[position]))) {
        hooks.slots[index] = deps;
        hooks.effects.push(effect);
      }
    },
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function mount(element: ReactNode) {
  vi.stubGlobal('document', { addEventListener: noop, removeEventListener: noop });
  const components = new Map<string, { type: unknown; slots: unknown[] }>();
  const nodes = () => {
    const effects: (() => void)[] = [];
    const found: ElementProps[] = [];
    function visit(node: ReactNode, path: string) {
      if (Array.isArray(node)) return node.forEach((child, index) => visit(child, `${path}.${index}`));
      if (!isValidElement<ElementProps>(node)) return;
      if (typeof node.type === 'function') {
        if (components.get(path)?.type !== node.type) components.set(path, { type: node.type, slots: [] });
        hooks = { path, slots: components.get(path)!.slots, offset: 0, effects };
        const child = (node.type as (props: ElementProps) => ReactNode)(node.props);
        hooks = undefined;
        visit(child, `${path}.child`);
      } else {
        if (typeof node.type === 'string') found.push({ ...node.props, tag: node.type });
        visit(node.props.children, `${path}.children`);
      }
    }
    visit(element, 'root');
    effects.forEach((effect) => effect());
    return found;
  };
  const find = (prop: string, value: unknown, matches: (node: ElementProps) => boolean = () => true) => {
    const node = nodes().find((node) => node[prop] === value && matches(node));
    if (!node) throw new Error(`Element with ${prop}=${String(value)} was not found`);
    return node;
  };
  return {
    nodes,
    find,
    click(prop: string, value: unknown) {
      const node = find(prop, value);
      if (!node.disabled) node.onClick!();
    },
    type(prop: string, value: unknown, entered: string) { find(prop, value).onChange!({ target: { value: entered } }); },
    key(prop: string, value: unknown, key: string, matches?: (node: ElementProps) => boolean) {
      find(prop, value, matches).onKeyDown!({ key, preventDefault: noop, stopPropagation: noop });
    },
  };
}

test('My jobs groups visible statuses in order and omits cancelled and expired jobs', async () => {
  const { MyJobsView } = await import('./MyJobs');
  const jobs = (['completed', 'filled', 'cancelled', 'in_review', 'expired', 'open'] as const).map((status) => ({
    id: status, title: `Fixture ${status}`, status, starts_at: '2030-01-01T08:00:00Z', price_cents: 25000, currency: 'ZAR' as const, area: null,
  }));
  const html = renderToStaticMarkup(<MyJobsView jobs={jobs} onOpen={noop} onPost={noop} />);
  const positions = ['open', 'in_review', 'filled', 'completed'].map((status) => html.indexOf(`Fixture ${status}`));
  expect(positions.every((position, index) => position >= 0 && (index === 0 || position > positions[index - 1]!))).toBe(true);
  expect(html).not.toContain('Fixture cancelled');
  expect(html).not.toContain('Fixture expired');
  expect(html).toMatch(/R250(?![.,]?\d)/);
});

test('detail displays applicants and only offers eligible actions', async () => {
  const { JobDetailView } = await import('./MyJobs');
  const job = {
    id: 'job', category_id: 'event', category_name: 'Event setup', title: 'Fixture detail', description: 'Fixture description',
    starts_at: '2030-01-01T08:00:00Z', location: { lat: -26, lng: 28 }, address: 'Example address',
    price_cents: 25000, currency: 'ZAR' as const, workers_needed: 2, status: 'in_review' as const,
    created_at: '2026-12-08T00:00:00Z', applicant_count: 3, has_booking: false, area: 'Gardens',
  };
  const render = (has_booking: boolean) =>
    renderToStaticMarkup(<JobDetailView job={{ ...job, has_booking }} onEdit={noop} onCancel={noop} />);
  expect(render(false)).toContain('Gardens');
  expect(render(false)).toContain(en.applicants.count.replace('{count}', '3'));
  expect(render(false)).toContain(`>${en.myJobs.edit}</button>`);
  expect(render(false)).not.toContain(`>${en.myJobs.cancel}</button>`);
  expect(render(true)).not.toContain(`>${en.myJobs.edit}</button>`);
});

test('the job page shows the limit, and says when it is reached', async () => {
  const { JobDetailView } = await import('./MyJobs');
  const job = {
    id: 'job', category_id: 'event', category_name: 'Event setup', title: 'Fixture detail', description: 'Fixture description',
    starts_at: '2030-01-01T08:00:00Z', location: { lat: -26, lng: 28 }, address: 'Example address',
    price_cents: 25000, currency: 'ZAR' as const, workers_needed: 2, status: 'open' as const,
    created_at: '2026-12-08T00:00:00Z', applicant_count: 3, has_booking: false, area: 'Gardens',
  };
  const render = (change: Partial<JobDetail>) =>
    renderToStaticMarkup(<JobDetailView job={{ ...job, ...change }} onEdit={noop} onCancel={noop} />);
  const reached = 'This job has reached its limit and takes no more applications. To get more, change the limit in Edit job.';
  expect(render({ applicant_cap: 3 })).toContain('Applicant limit: 3');
  expect(render({ applicant_cap: 3 })).toContain(reached);
  for (const change of [{ applicant_count: 2 }, { has_booking: true }, { status: 'in_review' as const }]) {
    const html = render({ applicant_cap: 3, ...change });
    expect(html).toContain('Applicant limit: 3');
    expect(html).not.toContain(reached);
  }
  expect(render({})).not.toContain('Applicant limit');
  expect(render({})).not.toContain(reached);
});

test('edit is prefilled and sends a partial update without changing a past start time', async () => {
  const saved = {
    id: 'job', category_id: 'event', category_name: 'Event setup', title: 'Set out tables', description: 'Fixture description',
    starts_at: '2020-01-01T08:17:27Z', location: { lat: -26, lng: 28 }, address: 'Example address',
    price_cents: 25000, currency: 'ZAR' as const, workers_needed: 2, status: 'open' as const,
    created_at: '2019-12-08T00:00:00Z', applicant_count: 3, has_booking: false, area: 'Gardens',
  };
  const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => Response.json(saved));
  const onSaved = vi.fn();
  const form = mount(<PostJobForm client={{ baseUrl: '', getToken: () => 'fixture', fetch: fetcher }} onDone={noop}
    editing={{ job: saved, onSaved, onUnavailable: noop }} />);
  expect(form.find('children', 'Event setup')).toBeTruthy();
  expect(form.find('value', saved.title)).toBeTruthy();
  expect(form.find('children', jobLocalTime(saved.starts_at))).toBeTruthy();
  form.type('tag', 'input', 'Move chairs');
  expect(form.find('maxLength', MAX_JOB_AREA_LENGTH).value).toBe('Gardens');
  form.type('maxLength', MAX_JOB_AREA_LENGTH, '');
  form.find('tag', 'form').onSubmit!({ preventDefault: noop });
  expect(form.find('inputMode', 'decimal').value).toBe('250');
  form.find('tag', 'form').onSubmit!({ preventDefault: noop });
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0]?.[0]).toBe('/v1/jobs/job');
  expect(fetcher.mock.calls[0]?.[1]?.method).toBe('PATCH');
  expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ title: 'Move chairs', area: '' });
});
