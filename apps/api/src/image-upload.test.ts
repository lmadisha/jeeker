import type { IncomingMessage, ServerResponse } from 'node:http';

import { expect, test, vi } from 'vitest';

import { readClip } from './image-upload';

function read(prefix: string, brand: string, type: string) {
  const bytes = Buffer.from(prefix + brand + '\x00\x00\x00\x00', 'latin1');
  const request = {
    headers: { 'content-type': type },
    async *iterator() { yield bytes.subarray(0, 7); yield bytes.subarray(7); },
  } as unknown as IncomingMessage;
  const writeHead = vi.fn();
  const response = { setHeader: vi.fn(), writeHead, end: vi.fn() } as unknown as ServerResponse;
  return { writeHead, result: readClip(request, response, 100, 'Too big.') };
}

test.each([
  ['isom', 'video/mp4', 'mp4'],
  ['mp42', 'video/mp4', 'mp4'],
  ['qt  ', 'video/quicktime', 'mov'],
])('detects %s from its ftyp box across chunks', async (brand, type, ext) => {
  await expect(read('\x00\x00\x00\x10ftyp', brand, type).result).resolves.toMatchObject({ format: { type, ext } });
});

test.each([
  ['\x00\x00\x00\x10free', 'isom', 'video/mp4'],
  ['\x00\x00\x00\x18ftyp', 'mp42', 'video/mp4'],
  ['\x00\x00\x00\x10ftyp', 'heic', 'video/mp4'],
  ['\x00\x00\x00\x10ftyp', 'qt  ', 'video/mp4'],
])('rejects an invalid, unsupported or mismatched ftyp', async (prefix, brand, type) => {
  const { result, writeHead } = read(prefix, brand, type);
  await expect(result).resolves.toBeUndefined();
  expect(writeHead).toHaveBeenCalledWith(415, expect.any(Object));
});
