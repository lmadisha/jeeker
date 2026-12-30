import type { IncomingMessage, ServerResponse } from 'node:http';

import { expect, test, vi } from 'vitest';

import { readClip, readImage } from './image-upload';
import { expectNoUploadMetadata, jpeg, jpegWithMetadata, makeClip } from './testing/uploads';

function read(prefix: string, brand: string, type: string) {
  const bytes = Buffer.from(prefix + brand + '\x00\x00\x00\x00', 'latin1');
  return upload(readClip, bytes, type, 100);
}

function upload(reader: typeof readClip | typeof readImage, bytes: Buffer, type: string, maxBytes = bytes.length) {
  const request = {
    headers: { 'content-type': type },
    async *iterator() { yield bytes.subarray(0, 7); yield bytes.subarray(7); },
  } as unknown as IncomingMessage;
  const writeHead = vi.fn();
  const end = vi.fn();
  const response = { setHeader: vi.fn(), writeHead, end } as unknown as ServerResponse;
  return { writeHead, end, result: reader(request, response, maxBytes, 'Too big.') };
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

test.each([
  ['image/jpeg', readImage, jpegWithMetadata()], ['video/mp4', readClip, makeClip({ metadata: true })],
] as const)('returns cleaned %s bytes from a chunked upload', async (type, reader, bytes) => {
  const result = await upload(reader, bytes, type).result;
  expect(result?.format.type).toBe(type);
  expectNoUploadMetadata(result!.bytes);
});

test.each([
  ['image/jpeg', readImage, jpeg.subarray(0, -1), 'Send a readable JPEG, PNG or WebP matching the Content-Type.'],
  ['video/mp4', readClip, makeClip().subarray(0, -1), 'Send a readable MP4 or QuickTime clip matching the Content-Type.'],
] as const)('rejects damaged %s even when the signature and header match', async (type, reader, bytes, message) => {
  const { result, writeHead, end } = upload(reader, bytes, type);
  await expect(result).resolves.toBeUndefined();
  expect(writeHead).toHaveBeenCalledWith(415, expect.any(Object));
  expect(end).toHaveBeenCalledWith(expect.stringContaining(message));
});

test('checks the incoming size even when cleaning would bring the image under the limit', async () => {
  const { result, writeHead } = upload(readImage, jpegWithMetadata(), 'image/jpeg', jpeg.length + 100);
  await expect(result).resolves.toBeUndefined();
  expect(writeHead).toHaveBeenCalledWith(413, expect.any(Object));
});
