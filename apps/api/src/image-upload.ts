import { Buffer } from 'node:buffer';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { sendError } from './http';

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function imageFormat(bytes: Buffer) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (bytes.subarray(0, pngSignature.length).equals(pngSignature)) return { type: 'image/png', ext: 'png' };
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
    && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('latin1', 12, 16))) {
    return { type: 'image/webp', ext: 'webp' };
  }
}

async function readBytes(
  request: IncomingMessage, response: ServerResponse, maxBytes: number, sizeError: string,
) {
  const chunks: Buffer[] = [];
  let size = 0;
  // Preserve the socket long enough to send 413 even when the request is chunked.
  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) {
      response.setHeader('Connection', 'close');
      sendError(response, 413, 'payload_too_large', sizeError);
      return;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

export function uploadContentType(request: IncomingMessage) {
  return request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
}

export async function readImage(
  request: IncomingMessage, response: ServerResponse, maxBytes: number, sizeError: string,
) {
  const bytes = await readBytes(request, response, maxBytes, sizeError);
  if (!bytes) return;
  const format = imageFormat(bytes);
  const contentType = uploadContentType(request);
  if (!format || contentType !== format.type) {
    sendError(response, 415, 'unsupported_media_type', 'Send a JPEG, PNG or WebP matching the Content-Type.');
    return;
  }
  return { bytes, format };
}

function clipFormat(bytes: Buffer) {
  if (bytes.length < 16 || bytes.toString('latin1', 4, 8) !== 'ftyp') return;
  const boxSize = bytes.readUInt32BE(0);
  if (boxSize < 16 || boxSize > bytes.length || boxSize % 4 !== 0) return;
  const brand = bytes.toString('latin1', 8, 12);
  if (brand === 'qt  ') return { type: 'video/quicktime', ext: 'mov' };
  if (/^iso[m2-9]$/.test(brand) || ['mp41', 'mp42', 'avc1', 'M4V ', 'MSNV', 'dash'].includes(brand)) {
    return { type: 'video/mp4', ext: 'mp4' };
  }
}

export async function readClip(
  request: IncomingMessage, response: ServerResponse, maxBytes: number, sizeError: string,
) {
  const bytes = await readBytes(request, response, maxBytes, sizeError);
  if (!bytes) return;
  const format = clipFormat(bytes);
  if (!format || uploadContentType(request) !== format.type) {
    sendError(response, 415, 'unsupported_media_type', 'Send an MP4 or QuickTime clip matching the Content-Type.');
    return;
  }
  return { bytes, format };
}
