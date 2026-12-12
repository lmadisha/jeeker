import { format } from 'node:util';

import { expect, vi } from 'vitest';

import type { FakeStorageAdapter } from '../adapters/storage.fake';

export async function expectPrivateUploadFailure(
  storage: FakeStorageAdapter, prefix: string, image: Uint8Array, exercise: () => Promise<unknown>,
) {
  const logs = [
    vi.spyOn(console, 'error'), vi.spyOn(console, 'log'),
    vi.spyOn(console, 'warn'), vi.spyOn(console, 'info'), vi.spyOn(console, 'debug'),
  ].map((log) => log.mockImplementation(() => undefined));
  const remove = vi.spyOn(storage, 'delete');
  const link = 'https://fake-storage.invalid/private-image';
  const marker = Buffer.from(image.subarray(3)).toString();
  vi.spyOn(storage, 'put').mockImplementationOnce(async (path) => {
    throw new Error(`${path} ${link} ${marker}`);
  });
  const failure = await exercise();
  expect(remove).not.toHaveBeenCalled();
  const output = [JSON.stringify(failure), ...logs.flatMap((log) => log.mock.calls.map((args) => format(args[0], ...args.slice(1))))].join('\n');
  for (const privateValue of [prefix, link, marker]) expect(output).not.toContain(privateValue);
}
