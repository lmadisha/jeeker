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

interface ClipBox {
  type: string;
  contents: Buffer;
}

function* clipBoxes(bytes: Buffer): Generator<ClipBox> {
  for (let offset = 0; offset < bytes.length;) {
    const remaining = bytes.length - offset;
    if (remaining < 8) throw new Error('Truncated box header');
    const shortSize = bytes.readUInt32BE(offset);
    const headerSize = shortSize === 1 ? 16 : 8;
    if (remaining < headerSize) throw new Error('Truncated box size');
    const boxSize = shortSize === 1 ? Number(bytes.readBigUInt64BE(offset + 8)) : shortSize || remaining;
    if (boxSize < headerSize || boxSize > remaining) throw new Error('Invalid box size');
    yield { type: bytes.toString('latin1', offset + 4, offset + 8), contents: bytes.subarray(offset + headerSize, offset + boxSize) };
    offset += boxSize;
  }
}

function duration(header: Buffer, offset: number) {
  let value: bigint;
  if (header[0] === 0) value = BigInt(header.readUInt32BE(offset));
  else if (header[0] === 1) value = header.readBigUInt64BE(offset + 8);
  else throw new Error('Unsupported duration version');
  const unknown = header[0] === 0 ? 0xffff_ffffn : 0xffff_ffff_ffff_ffffn;
  if (value === 0n || value === unknown) throw new Error('Unknown duration');
  return value;
}

/** MP4 and QuickTime store movie and track presentation durations in the movie timescale. */
export function clipDurationWithin(bytes: Buffer, seconds: number): boolean | undefined {
  try {
    let movie: Buffer | undefined;
    let hasMediaData = false;
    for (const box of clipBoxes(bytes)) {
      // Fragmented uploads can extend playback beyond the duration in the movie header.
      if (box.type === 'moof') return;
      if (box.type === 'mdat') hasMediaData ||= box.contents.length > 0;
      if (box.type !== 'moov') continue;
      if (movie) return;
      movie = box.contents;
    }
    if (!movie || !hasMediaData) return;

    let movieHeader: Buffer | undefined;
    let longestTrack = 0n;
    for (const box of clipBoxes(movie)) {
      if (box.type === 'mvex') return;
      if (box.type === 'mvhd') {
        if (movieHeader) return;
        movieHeader = box.contents;
      }
      if (box.type !== 'trak') continue;

      let trackDuration: bigint | undefined;
      for (const child of clipBoxes(box.contents)) {
        if (child.type !== 'tkhd') continue;
        if (trackDuration !== undefined) return;
        trackDuration = duration(child.contents, 20);
      }
      if (trackDuration === undefined) return;
      if (trackDuration > longestTrack) longestTrack = trackDuration;
    }
    if (!movieHeader || longestTrack === 0n) return;
    const movieDuration = duration(movieHeader, 16);
    const ticksPerSecond = movieHeader.readUInt32BE(movieHeader[0] === 0 ? 12 : 20);
    if (ticksPerSecond === 0) return;
    const maxTicks = BigInt(seconds) * BigInt(ticksPerSecond);
    return movieDuration <= maxTicks && longestTrack <= maxTicks;
  } catch {
    // Invalid box sizes and truncated numeric fields are unsupported media.
    return undefined;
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
