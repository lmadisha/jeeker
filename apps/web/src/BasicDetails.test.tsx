// @vitest-environment jsdom

import { en } from '@jeeker/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import { BasicDetailsForm } from './BasicDetails';

test('renders the fields with a native date input, themed, Continue disabled and an enabled photo control', () => {
  const html = renderToStaticMarkup(
    <BasicDetailsForm client={{ baseUrl: '', getToken: () => null }} onDone={() => {}} />,
  );
  for (const label of [en.details.title, en.details.firstName, en.details.surname, en.details.dateOfBirth]) {
    expect(html).toContain(label);
  }
  expect(html).toContain('type="date"');
  expect(html).toContain('light-dark(');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Continue<\/button>/);
  expect(html).toMatch(/<button(?![^>]*disabled)[^>]*>Add a photo/);
  expect(html).toContain(en.details.photoPlaceholder);
});

test.each([200, 413])('uploads a picked photo and handles status %i', async (status) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const output = new Blob(['compressed'], { type: 'image/jpeg' });
  const photoUrl = 'https://fake-storage.invalid/photo';
  const file = new File(['source'], 'photo.png', { type: 'image/png' });
  const bitmap = { width: 2048, height: 1024, close: vi.fn() };
  const drawImage = vi.fn();
  const fetch = vi.fn(async (_url: string, init: { method: string }) => ({
    ok: init.method === 'GET' || status === 200,
    status: init.method === 'GET' ? 200 : status,
    json: async () => ({ photo_url: init.method === 'GET' ? null : photoUrl }),
  }));
  vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(output));

  try {
    await act(async () => root.render(
      <BasicDetailsForm client={{ baseUrl: '', getToken: () => 'test', fetch }} onDone={() => {}} />,
    ));
    expect(container.textContent).toContain(en.details.photoPlaceholder);
    const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
    const openPicker = vi.spyOn(input, 'click');
    await act(async () => container.querySelector<HTMLButtonElement>('button[type=button]')!.click());
    expect(openPicker).toHaveBeenCalledOnce();
    Object.defineProperty(input, 'files', { value: [file] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1024, 512);
    expect(fetch).toHaveBeenCalledWith('/v1/me/photo', {
      method: 'PUT',
      headers: { Authorization: 'Bearer test', 'Content-Type': 'image/jpeg', 'Idempotency-Key': expect.any(String) },
      body: await output.arrayBuffer(),
    });
    if (status === 200) expect(container.querySelector('img')?.getAttribute('src')).toBe(photoUrl);
    else expect(container.querySelector('[role=alert]')?.textContent).toContain(en.details.photoTooLarge);
  } finally {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
