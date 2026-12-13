// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { AdminApp } from './AdminApp';

test('a moderator reviews an image and retries the confirmed rejection with the same key', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const item = { id: 'fixture', kind: 'id_document', userId: 'worker', firstName: 'Ari', submittedAt: '2026-12-12T08:00:00.000Z' };
  const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const fetch = vi.fn()
    .mockResolvedValueOnce(reply({ id: 'staff', admin_level: 'moderator', suspended: false }))
    .mockResolvedValueOnce(reply({ queues: { jobsInReview: 0, openDisputes: 0, pendingVerifications: 1 } }))
    .mockRejectedValueOnce(new TypeError('Offline'))
    .mockResolvedValueOnce(reply({ verifications: [item] }))
    .mockResolvedValueOnce(reply({ url: 'https://storage.invalid/fixture', expiresAt: new Date(Date.now() + 300_000).toISOString() }))
    .mockRejectedValueOnce(new TypeError('Offline'))
    .mockResolvedValueOnce(reply({ verification: { id: item.id, status: 'rejected' } }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetch);
  sessionStorage.setItem('jeeker-admin-session', 'session');
  async function click(label: string) {
    const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  }
  try {
    await act(async () => root.render(<AdminApp />));
    await click('Review ID documents and certificates');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Could not connect. Check your connection and try again.');
    await click('Try again');
    expect(container.textContent).toContain('Ari');
    await click('Review Ari');
    const image = container.querySelector('img');
    expect(image?.getAttribute('src')).toBe('https://storage.invalid/fixture');
    await act(async () => image?.dispatchEvent(new Event('load')));
    await click('Reject');
    const reason = container.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(reason, 'Unreadable');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(fetch).toHaveBeenCalledTimes(5);
    await click('Confirm rejection');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('You are offline');
    await click('Try again');
    expect(fetch.mock.calls[5]).toEqual(fetch.mock.calls[6]);
    expect(JSON.parse(String(fetch.mock.calls[6]?.[1]?.body))).toEqual({ decision: 'reject', reason: 'Unreadable' });
    expect(container.textContent).toContain('Nothing is waiting for review');
    expect(container.querySelector('img')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
});

test('an expired image link is refetched on error and by Reload image, with the reason hint shown', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const item = { id: 'fixture', kind: 'id_document', userId: 'worker', firstName: 'Ari', submittedAt: '2026-12-12T08:00:00.000Z' };
  const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const link = (url: string) => reply({ url, expiresAt: new Date(Date.now() + 300_000).toISOString() });
  const fetch = vi.fn()
    .mockResolvedValueOnce(reply({ id: 'staff', admin_level: 'moderator', suspended: false }))
    .mockResolvedValueOnce(reply({ queues: { jobsInReview: 0, openDisputes: 0, pendingVerifications: 1 } }))
    .mockResolvedValueOnce(reply({ verifications: [item] }))
    .mockResolvedValueOnce(link('https://storage.invalid/one'))
    .mockResolvedValueOnce(link('https://storage.invalid/two'))
    .mockResolvedValueOnce(link('https://storage.invalid/three'));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetch);
  sessionStorage.setItem('jeeker-admin-session', 'session');
  async function click(label: string) {
    const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  }
  try {
    await act(async () => root.render(<AdminApp />));
    await click('Review ID documents and certificates');
    await click('Review Ari');
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://storage.invalid/one');
    await act(async () => container.querySelector('img')?.dispatchEvent(new Event('error')));
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://storage.invalid/two');
    await act(async () => container.querySelector('img')?.dispatchEvent(new Event('error')));
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Could not load the ID image');
    await click('Reload image');
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://storage.invalid/three');
    await click('Reject');
    expect(container.textContent).toContain('Do not copy ID numbers or personal details');
  } finally {
    await act(async () => root.unmount());
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
});

test('a certificate shows its requirement and is decided through the certificate endpoints', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const item = {
    id: 'cert', kind: 'certificate', userId: 'worker', firstName: 'Ari', submittedAt: '2026-12-12T08:00:00.000Z',
    requirementName: 'Safety certificate', categoryName: 'Event setup',
  };
  const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const fetch = vi.fn()
    .mockResolvedValueOnce(reply({ id: 'staff', admin_level: 'moderator', suspended: false }))
    .mockResolvedValueOnce(reply({ queues: { jobsInReview: 0, openDisputes: 0, pendingVerifications: 1 } }))
    .mockResolvedValueOnce(reply({ verifications: [item] }))
    .mockResolvedValueOnce(reply({ url: 'https://storage.invalid/cert', expiresAt: new Date(Date.now() + 300_000).toISOString() }))
    .mockResolvedValueOnce(reply({ verification: { id: item.id, status: 'approved' } }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetch);
  sessionStorage.setItem('jeeker-admin-session', 'session');
  async function click(label: string) {
    const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  }
  try {
    await act(async () => root.render(<AdminApp />));
    await click('Review ID documents and certificates');
    expect(container.textContent).toContain('Certificate: Safety certificate (Event setup)');
    await click('Review Ari');
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('Submitted certificate');
    expect(String(fetch.mock.calls[3]?.[0])).toContain('/v1/admin/certificates/cert/image');
    await click('Approve');
    await click('Confirm approval');
    expect(String(fetch.mock.calls[4]?.[0])).toContain('/v1/admin/certificates/cert/decision');
    expect(container.textContent).toContain('Nothing is waiting for review');
  } finally {
    await act(async () => root.unmount());
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
});
