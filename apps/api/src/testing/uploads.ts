import { crc32 } from 'node:zlib';

import { expect } from 'vitest';

export const images = [
  ['image/jpeg', 'jpg', '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAABAAEDAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAVAQEBAAAAAAAAAAAAAAAAAAAHCf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ADoDFU3/2Q=='],
  ['image/png', 'png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQMAAAAl21bKAAAAA1BMVEX/AAAZ4gk3AAAACklEQVQI12NgAAAAAgAB4iG8MwAAAABJRU5ErkJggg=='],
  ['image/webp', 'webp', 'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoBAAEAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA='],
] as const;
export const jpeg = Buffer.from(images[0][2], 'base64');
export const png = Buffer.from(images[1][2], 'base64');
export const webp = Buffer.from(images[2][2], 'base64');

export const anotherJpeg = Buffer.from(jpeg);
anotherJpeg[25] = 9; // First quantization value, in the DQT segment after JFIF.

export const metadataTexts = ['+12.3456-012.3456/', 'Imaginary Pocket Camera', '2099:01:02 03:04:05'];
export const privateMetadata = Buffer.from(metadataTexts.join('\0'));
const gps = Buffer.from('0000000c0000000100000014000000010000114000000064', 'hex');
const gpsLE = Buffer.from(gps).swap32();

export function expectNoUploadMetadata(bytes: Uint8Array) {
  const stored = Buffer.from(bytes);
  for (const marker of [...metadataTexts, gps, gpsLE]) {
    expect(stored.includes(marker), `stored metadata: ${Buffer.isBuffer(marker) ? marker.toString('hex') : marker}`).toBe(false);
  }
}

function exif(order: 'II' | 'MM', orientation: number) {
  const tiff = Buffer.alloc(160);
  const u16 = (at: number, value: number) => order === 'II' ? tiff.writeUInt16LE(value, at) : tiff.writeUInt16BE(value, at);
  const u32 = (at: number, value: number) => order === 'II' ? tiff.writeUInt32LE(value, at) : tiff.writeUInt32BE(value, at);
  tiff.write(order);
  u16(2, 42);
  u32(4, 8);
  u16(8, 4);
  const entries = [[0x0112, 3, 1, orientation], [0x0110, 2, Buffer.byteLength(metadataTexts[1]!) + 1, 104],
    [0x0132, 2, 20, 128], [0x8825, 4, 1, 62]] as const;
  entries.forEach(([tag, type, count, value], index) => {
    const at = 10 + index * 12;
    u16(at, tag);
    u16(at + 2, type);
    u32(at + 4, count);
    if (type === 3) u16(at + 8, value);
    else u32(at + 8, value);
  });
  u16(62, 2);
  u16(64, 1); u16(66, 2); u32(68, 2); tiff.write('N', 72);
  u16(76, 2); u16(78, 5); u32(80, 3); u32(84, 160);
  tiff.write(metadataTexts[1]!, 104);
  tiff.write(metadataTexts[2]!, 128);
  return Buffer.concat([tiff, order === 'II' ? gpsLE : gps]);
}

export function jpegSegment(marker: number, payload: Buffer) {
  const header = Buffer.from([0xff, marker, 0, 0]);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

export const iccSegment = jpegSegment(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01synthetic colour profile', 'latin1'));

export function jpegWithMetadata(order: 'II' | 'MM' = 'MM', orientation = 6) {
  return Buffer.concat([
    jpeg.subarray(0, 20), iccSegment,
    jpegSegment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), exif(order, orientation)])),
    jpegSegment(0xe1, Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0'), privateMetadata])),
    jpegSegment(0xe2, Buffer.concat([Buffer.from('MPF\0'), privateMetadata])),
    jpegSegment(0xed, Buffer.concat([Buffer.from('Photoshop 3.0\0'), privateMetadata])),
    jpegSegment(0xfe, privateMetadata), jpeg.subarray(20), jpeg, privateMetadata,
  ]);
}

export function pngChunk(type: string, payload: Buffer) {
  const chunk = Buffer.alloc(12 + payload.length);
  chunk.writeUInt32BE(payload.length);
  chunk.write(type, 4, 'latin1');
  payload.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

export const anotherPng = Buffer.concat([png.subarray(0, 33), pngChunk('PLTE', Buffer.of(7, 8, 9)), png.subarray(48)]);
export const pngWithMetadata = Buffer.concat([
  png.subarray(0, 33), pngChunk('eXIf', exif('II', 6)),
  pngChunk('tEXt', Buffer.concat([Buffer.from('Place\0'), privateMetadata])),
  pngChunk('iTXt', Buffer.concat([Buffer.from('Place\0\0\0\0\0'), privateMetadata])),
  pngChunk('tIME', Buffer.of(8, 51, 1, 2, 3, 4, 5)), png.subarray(33), privateMetadata,
]);

export function webpChunk(type: string, payload: Buffer) {
  const chunk = Buffer.alloc(8 + payload.length + payload.length % 2);
  chunk.write(type, 0, 'latin1');
  chunk.writeUInt32LE(payload.length, 4);
  payload.copy(chunk, 8);
  return chunk;
}

export function webpFile(...chunks: Buffer[]) {
  const file = Buffer.concat([webp.subarray(0, 12), ...chunks]);
  file.writeUInt32LE(file.length - 8, 4);
  return file;
}

export const webpWithMetadata = webpFile(webpChunk('VP8X', Buffer.of(0x0c, ...Buffer.alloc(9))),
  webp.subarray(12), webpChunk('EXIF', exif('MM', 6)), webpChunk('XMP ', privateMetadata));

export function clipBox(type: string, ...parts: Buffer[]) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + parts.reduce((size, part) => size + part.length, 0));
  header.write(type, 4, 'latin1');
  return Buffer.concat([header, ...parts]);
}

export const mediaSamples = Buffer.from('picture samples\0sound samples');

export function makeClip({ brand = 'mp42', movieMilliseconds = 12_000, trackMilliseconds = movieMilliseconds,
  version = 0, metadata = false, extraSamples = Buffer.alloc(0), extraTrack,
  pictureBoxes = Buffer.alloc(0), soundEntry = Buffer.alloc(28), soundDescriptionVersion = 0 }:
  { brand?: string; movieMilliseconds?: number; trackMilliseconds?: number; version?: 0 | 1; metadata?: boolean;
    extraSamples?: Buffer; extraTrack?: (firstOffset: number) => Buffer;
    pictureBoxes?: Buffer; soundEntry?: Buffer; soundDescriptionVersion?: number } = {}) {
  function timed(size: number, durationOffset: number, milliseconds: number, timescaleOffset?: number) {
    const header = Buffer.alloc(size + (version ? 12 : 0));
    header[0] = version;
    if (metadata) header.fill(0x71, 4, version ? 20 : 12);
    if (timescaleOffset !== undefined) header.writeUInt32BE(1000, timescaleOffset + (version ? 8 : 0));
    if (version) header.writeBigUInt64BE(BigInt(milliseconds), durationOffset + 8);
    else header.writeUInt32BE(milliseconds, durationOffset);
    return header;
  }

  function track(type: 'vide' | 'soun') {
    const handler = Buffer.alloc(24);
    handler.write(type, 8);
    const entry = type === 'vide' ? Buffer.alloc(78 + pictureBoxes.length) : soundEntry;
    if (type === 'vide') pictureBoxes.copy(entry, 78);
    if (type === 'vide' && metadata) {
      entry[42] = Buffer.byteLength(metadataTexts[1]!);
      entry.write(metadataTexts[1]!, 43);
    }
    const descriptions = Buffer.of(type === 'soun' ? soundDescriptionVersion : 0, 0, 0, 0, 0, 0, 0, 1);
    const source = clipBox('dinf', clipBox('dref', Buffer.of(0, 0, 0, 0, 0, 0, 0, 1),
      clipBox('alis', Buffer.of(0, 0, 0, 1), ...(metadata ? [privateMetadata] : []))));
    return clipBox('trak', clipBox('tkhd', timed(84, 20, trackMilliseconds)), clipBox('mdia',
      clipBox('mdhd', timed(24, 16, trackMilliseconds, 12)),
      clipBox('hdlr', handler, ...(metadata ? [privateMetadata] : [])),
      clipBox('minf', source, clipBox('stbl', clipBox('stsd', descriptions, clipBox(type === 'vide' ? 'avc1' : 'mp4a', entry))))));
  }

  const ftyp = clipBox('ftyp', Buffer.from(brand), Buffer.alloc(4));
  const top = metadata ? [clipBox('uuid', Buffer.alloc(16), privateMetadata), clipBox('free', privateMetadata)] : [];
  const firstOffset = ftyp.length + top.reduce((size, box) => size + box.length, 0) + 8 + mediaSamples.length;
  const movie = clipBox('moov', clipBox('mvhd', timed(100, 16, movieMilliseconds, 12)), track('vide'), track('soun'),
    ...(extraTrack ? [extraTrack(firstOffset)] : []),
    ...(metadata ? [clipBox('udta', privateMetadata), clipBox('meta', privateMetadata)] : []));
  return Buffer.concat([ftyp, ...top, clipBox('mdat', mediaSamples, extraSamples), movie]);
}
