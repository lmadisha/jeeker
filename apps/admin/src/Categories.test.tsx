// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { AdminApp } from './AdminApp';

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const failure = (status: number, code: string) => reply({ error: { code, message: 'No' } }, status);
const gardening = {
  id: 'c1', name: 'Gardening', needsReview: false, isActive: true,
  requirements: [{ id: 'r1', name: 'Safety certificate', isActive: true }],
};

async function setup(responses: (Response | Error)[], adminLevel = 'super_admin') {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const fetch = vi.fn();
  fetch
    .mockResolvedValueOnce(reply({ id: 'me', admin_level: adminLevel, suspended: false }))
    .mockResolvedValueOnce(reply({ queues: { jobsInReview: 0, openDisputes: 0, pendingVerifications: 0 } }));
  for (const response of responses) {
    if (response instanceof Error) fetch.mockRejectedValueOnce(response);
    else fetch.mockResolvedValueOnce(response);
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetch);
  sessionStorage.setItem('jeeker-admin-session', 'session');
  async function click(label: string) {
    const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
    expect(button, label).toBeDefined();
    await act(async () => button!.click());
  }
  async function type(label: string, value: string) {
    const field = [...container.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  const submit = () => act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await act(async () => root.render(<AdminApp />));
  const done = async () => {
    await act(async () => root.unmount());
    container.remove();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  };
  return { container, fetch, click, type, submit, done };
}

test('only a super admin sees the categories link', async () => {
  const { container, done } = await setup([], 'moderator');
  try {
    expect([...container.querySelectorAll('button')].some((b) => b.textContent === 'Categories')).toBe(false);
  } finally {
    await done();
  }
});

test('shows loading, offline with retry, the empty state and then the list', async () => {
  const { container, click, done } = await setup([
    new TypeError('Offline'),
    reply({ categories: [] }),
    reply({ categories: [gardening, { ...gardening, id: 'c2', name: 'Cleaning', needsReview: true, isActive: false, requirements: [] }] }),
  ]);
  try {
    await click('Categories');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Could not connect. Check your connection and try again.');
    await click('Try again');
    expect(container.textContent).toContain('There are no categories yet');
    await click('Back to overview');
    await click('Categories');
    expect(container.textContent).toContain('Gardening');
    expect(container.textContent).toContain('Cleaning · Checked by staff · Hidden');
  } finally {
    await done();
  }
});

test('creates a category, retrying the same save with the same key, then reports a taken name', async () => {
  const { container, fetch, click, type, submit, done } = await setup([
    reply({ categories: [] }),
    new TypeError('Offline'),
    reply({ category: { id: 'c3', name: 'Painting', needsReview: false, isActive: true } }, 201),
    reply({ categories: [{ id: 'c3', name: 'Painting', needsReview: false, isActive: true, requirements: [] }] }),
    failure(409, 'name_taken'),
  ]);
  try {
    await click('Categories');
    await click('Add a category');
    await type('Name', 'x');
    await submit();
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Enter a name');
    await type('Name', ' Painting ');
    await submit();
    expect(container.querySelector('[role=alert]')?.textContent).toContain('You are offline');
    await submit();
    const [first, second] = [fetch.mock.calls[3]!, fetch.mock.calls[4]!];
    expect(first[1].headers['Idempotency-Key']).toBe(second[1].headers['Idempotency-Key']);
    expect(String(second[0])).toContain('/v1/admin/categories');
    expect(second[1].method).toBe('POST');
    expect(JSON.parse(String(second[1].body))).toEqual({ name: 'Painting', needsReview: false, isActive: true });
    expect(container.textContent).toContain('Nothing is required for this category');
    await type('Name', 'painting');
    await submit();
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Another category already has that name');
  } finally {
    await done();
  }
});

test('adds, edits and deactivates a requirement', async () => {
  const { container, fetch, click, type, done } = await setup([
    reply({ categories: [gardening] }),
    reply({ requirement: { id: 'r2', name: 'Ladder training', isActive: true } }, 201),
    reply({ categories: [{ ...gardening, requirements: [...gardening.requirements, { id: 'r2', name: 'Ladder training', isActive: true }] }] }),
    reply({ requirement: { id: 'r1', name: 'Safety certificate', isActive: false } }),
    reply({ categories: [{ ...gardening, requirements: [{ id: 'r1', name: 'Safety certificate', isActive: false }] }] }),
  ]);
  try {
    await click('Categories');
    await click('Edit Gardening');
    expect(container.textContent).toContain('Safety certificate');
    const forms = () => [...container.querySelectorAll('form')];
    await type('Requirement', 'Ladder training');
    await act(async () => {
      forms().at(-1)!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(String(fetch.mock.calls[3]![0])).toContain('/v1/admin/categories/c1/requirements');
    expect(JSON.parse(String(fetch.mock.calls[3]![1].body))).toEqual({ name: 'Ladder training', isActive: true });
    expect(container.textContent).toContain('Ladder training');
    await click('Stop requiring Safety certificate');
    expect(fetch.mock.calls[5]![1].method).toBe('PUT');
    expect(String(fetch.mock.calls[5]![0])).toContain('/v1/admin/categories/c1/requirements/r1');
    expect(JSON.parse(String(fetch.mock.calls[5]![1].body))).toEqual({ name: 'Safety certificate', isActive: false });
    expect(container.textContent).toContain('Safety certificate · No longer required');
  } finally {
    await done();
  }
});
