import { crc32 } from 'node:zlib';

import { expect, test } from 'vitest';

import { clipDurationWithin } from './image-upload';
import { stripMetadata } from './strip-metadata';
import {
  clipBox, expectNoUploadMetadata, iccSegment, images, jpeg, jpegSegment, jpegWithMetadata, makeClip, mediaSamples,
  png, pngChunk, pngWithMetadata, privateMetadata, webp, webpChunk, webpFile, webpWithMetadata,
} from './testing/uploads';

const orientation = Buffer.from('4d4d002a00000008000101120003000000010006000000000000', 'hex');
const exif = Buffer.concat([Buffer.from('Exif\0\0'), orientation]);
const jpegWithoutExif = Buffer.concat([jpeg.subarray(0, 20), iccSegment, jpeg.subarray(20)]);

test.each(['II', 'MM'] as const)('JPEG keeps JFIF, ICC, picture and orientation from %s EXIF', (order) => {
  const result = stripMetadata(jpegWithMetadata(order), 'image/jpeg')!;
  expectNoUploadMetadata(result);
  expect(result).toEqual(Buffer.concat([jpeg.subarray(0, 20), iccSegment, jpegSegment(0xe1, exif), jpeg.subarray(20)]));
});

test('JPEG drops upright or damaged EXIF without losing the picture', () => {
  const damaged = Buffer.concat([jpegWithoutExif.subarray(0, 2), jpegSegment(0xe1, Buffer.from('Exif\0\0MM')),
    jpegWithoutExif.subarray(2)]);
  for (const input of [jpegWithMetadata('MM', 1), damaged]) {
    expect(stripMetadata(input, 'image/jpeg')).toEqual(jpegWithoutExif);
  }
});

test('JPEG drops stray, stuffed and fill bytes between segments', () => {
  const input = Buffer.concat([jpeg.subarray(0, 158), Buffer.of(0x10, 0xff, 0x00, 0x10, 0xff), jpeg.subarray(158)]);
  expect(stripMetadata(input, 'image/jpeg')).toEqual(jpeg);
});

test('JPEG keeps stuffed bytes and restart markers in the picture data', () => {
  const markers = Buffer.from('ff00ffd0ffd1ffd2ffd3ffd4ffd5ffd6ffd7', 'hex');
  const input = Buffer.concat([jpeg.subarray(0, -2), markers, jpeg.subarray(-2)]);
  expect(stripMetadata(input, 'image/jpeg')).toEqual(input);
});

test('PNG keeps only orientation with a fresh EXIF checksum and ends at IEND', () => {
  const result = stripMetadata(pngWithMetadata, 'image/png')!;
  expectNoUploadMetadata(result);
  expect(result).toEqual(Buffer.concat([png.subarray(0, 33), pngChunk('eXIf', orientation), png.subarray(33)]));
  const start = result.indexOf('eXIf');
  const end = start + 4 + orientation.length;
  expect(result.readUInt32BE(end)).toBe(crc32(result.subarray(start, end)));
});

test('PNG refuses an unknown critical chunk', () => {
  const input = Buffer.concat([png.subarray(0, 33), pngChunk('JuNk', privateMetadata), png.subarray(33)]);
  expect(stripMetadata(input, 'image/png')).toBeUndefined();
});

test('PNG drops an unknown ancillary chunk', () => {
  const input = Buffer.concat([png.subarray(0, 33), pngChunk('juNk', privateMetadata), png.subarray(33)]);
  expect(stripMetadata(input, 'image/png')).toEqual(png);
});

test('WebP keeps orientation, updates the flags and RIFF size and drops XMP', () => {
  const result = stripMetadata(webpWithMetadata, 'image/webp')!;
  expectNoUploadMetadata(result);
  expect(result).toEqual(webpFile(webpChunk('VP8X', Buffer.of(0x08, ...Buffer.alloc(9))),
    webp.subarray(12), webpChunk('EXIF', orientation)));
  expect(result.readUInt32LE(4)).toBe(result.length - 8);
  expect(result[20]).toBe(0x08);
});

test('simple WebP drops metadata without adding an extended header', () => {
  const input = webpFile(webp.subarray(12), webpChunk('EXIF', privateMetadata), webpChunk('XMP ', privateMetadata));
  expect(stripMetadata(input, 'image/webp')).toEqual(webp);
});

test.each(images)('clean %s comes back unchanged', (type, _ext, encoded) => {
  const bytes = Buffer.from(encoded, 'base64');
  expect(stripMetadata(Buffer.from(bytes), type)).toEqual(bytes);
});

test.each([
  ['mp42', 'video/mp4', 0], ['mp42', 'video/mp4', 1],
  ['qt  ', 'video/quicktime', 0], ['qt  ', 'video/quicktime', 1],
] as const)('%s %s version %i removes clip metadata without moving picture or sound', (brand, type, version) => {
  const input = makeClip({ brand, metadata: true, version });
  const sampleStart = input.indexOf('mdat') + 4;
  const removed = ['uuid', 'free', 'udta', 'meta'].map((tag) => input.indexOf(tag) - 4);
  const times = [...input.toString('latin1').matchAll(/mvhd|tkhd|mdhd/g)].map(({ index }) => index + 8);
  const handlers = [...input.toString('latin1').matchAll(/hdlr/g)].map(({ index }) => index + 28);
  const encoder = input.indexOf('avc1') + 46;
  const sources = [...input.toString('latin1').matchAll(/alis/g)].map(({ index }) => index + 8);
  const result = stripMetadata(Buffer.from(input), type)!;
  expectNoUploadMetadata(result);
  expect(result.length).toBe(input.length);
  expect(result.subarray(sampleStart, sampleStart + mediaSamples.length)).toEqual(mediaSamples);
  for (const offset of removed) {
    const size = input.readUInt32BE(offset);
    expect(result.subarray(offset, offset + size)).toEqual(clipBox('free', Buffer.alloc(size - 8)));
  }
  for (const offset of times) expect(result.subarray(offset, offset + (version ? 16 : 8))).toEqual(Buffer.alloc(version ? 16 : 8));
  for (const offset of handlers) expect(result.subarray(offset, offset + privateMetadata.length)).toEqual(Buffer.alloc(privateMetadata.length));
  expect(result.subarray(encoder, encoder + 32)).toEqual(Buffer.alloc(32));
  for (const offset of sources) {
    const end = offset + privateMetadata.length;
    expect(result.subarray(offset - 12, end)).toEqual(Buffer.concat([input.subarray(offset - 12, offset), Buffer.alloc(privateMetadata.length)]));
  }
  expect(clipDurationWithin(result, 12)).toBe(true);
  expect(clipDurationWithin(result, 11)).toBe(false);
});

test('keeps picture settings and blanks private boxes before a four-byte terminator', () => {
  const settings = Buffer.concat(['avcC', 'hvcC', 'av1C', 'esds', 'colr', 'pasp'].map((type) => clipBox(type, Buffer.of(1, 2, 3))));
  const pictureBoxes = Buffer.concat([settings, clipBox('uuid', privateMetadata), clipBox('udta', privateMetadata), Buffer.alloc(4)]);
  const input = makeClip({ pictureBoxes });
  const start = input.indexOf('avcC') - 4;
  const result = stripMetadata(Buffer.from(input), 'video/mp4')!;
  const free = clipBox('free', Buffer.alloc(privateMetadata.length));
  expect(result.length).toBe(input.length);
  expectNoUploadMetadata(result);
  expect(result.subarray(start, start + pictureBoxes.length)).toEqual(Buffer.concat([settings, free, free, Buffer.alloc(4)]));
});

test.each([
  ['MP4', 0, 0, 28], ['QuickTime 1', 1, 0, 44], ['QuickTime 2', 2, 0, 64], ['stsd version 1', 1, 1, 28],
] as const)('keeps sound settings and blanks private boxes in %s entries', (form, entryVersion, soundDescriptionVersion, fixedSize) => {
  const esds = clipBox('esds', Buffer.of(1, 2, 3));
  const privateBox = clipBox('uuid', privateMetadata);
  const free = clipBox('free', Buffer.alloc(privateMetadata.length));
  const fixed = Buffer.alloc(fixedSize);
  fixed.writeUInt16BE(entryVersion, 8);
  fixed.fill(0x31, 28);
  const wave = [clipBox('frma', Buffer.from('mp4a')), clipBox('mp4a', words(0)), esds];
  const terminator = clipBox('\0\0\0\0');
  const chan = clipBox('chan', words(1, 2, 3));
  const boxes = (metadata: Buffer) => fixedSize === 28 ? [esds, metadata] : [clipBox('wave', ...wave, metadata, terminator), chan];
  const soundEntry = Buffer.concat([fixed, ...boxes(privateBox)]);
  const brand = form === 'MP4' ? 'mp42' : 'qt  ';
  const input = makeClip({ brand, soundEntry, soundDescriptionVersion });
  const start = input.indexOf('mp4a', 16) + 4;
  const result = stripMetadata(Buffer.from(input), brand === 'mp42' ? 'video/mp4' : 'video/quicktime')!;
  expect(result.length).toBe(input.length);
  expectNoUploadMetadata(result);
  expect(result.subarray(start, start + soundEntry.length)).toEqual(Buffer.concat([fixed, ...boxes(free)]));
});

test.each([[Buffer.alloc(3)], [Buffer.of(0, 0, 0, 1)]])('refuses a malformed sample entry ending in %s', (tail) => {
  const input = makeClip({ pictureBoxes: Buffer.concat([clipBox('avcC', Buffer.of(1, 2, 3)), tail]) });
  expect(stripMetadata(input, 'video/mp4')).toBeUndefined();
});

function words(...values: number[]) {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => bytes.writeUInt32BE(value, index * 4));
  return bytes;
}

function locationTrack(runs: Buffer, sizes: Buffer, offsets: number[], wide = false, sizeBox = 'stsz') {
  const handler = Buffer.alloc(24);
  handler.write('meta', 8);
  const index = Buffer.alloc(8 + offsets.length * (wide ? 8 : 4));
  index.writeUInt32BE(offsets.length, 4);
  offsets.forEach((offset, chunk) => {
    if (wide) index.writeBigUInt64BE(BigInt(offset), 8 + 8 * chunk);
    else index.writeUInt32BE(offset, 8 + 4 * chunk);
  });
  return clipBox('trak', clipBox('mdia', clipBox('hdlr', handler), clipBox('minf', clipBox('stbl',
    clipBox('stsc', runs), clipBox(sizeBox, sizes), clipBox(wide ? 'co64' : 'stco', index)))));
}

test.each([[false, false], [false, true], [true, false], [true, true]])(
  'blanks location-track chunks and keeps other samples (co64=%s, fixed size=%s)', (wide, fixed) => {
    const extraSamples = Buffer.alloc(Math.ceil(privateMetadata.length / 5) * 5);
    privateMetadata.copy(extraSamples);
    const size = extraSamples.length / 5;
    const lengths = fixed ? [size, size, size, size, size] : [size - 2, size + 1, size - 1, size + 2, size];
    const sizes = words(0, fixed ? size : 0, 5, ...(fixed ? [] : lengths));
    const input = makeClip({ extraSamples, extraTrack: (at) => locationTrack(words(0, 2, 1, 1, 1, 2, 2, 1),
      sizes, [at, at + lengths[0]!, at + lengths[0]! + lengths[1]! + lengths[2]!], wide) });
    const start = input.indexOf('mdat') + 4;
    const track = input.lastIndexOf('trak') - 4;
    const result = stripMetadata(Buffer.from(input), 'video/mp4')!;
    expectNoUploadMetadata(result);
    expect(result.length).toBe(input.length);
    expect(result.subarray(start, start + mediaSamples.length)).toEqual(mediaSamples);
    expect(result.subarray(start + mediaSamples.length, start + mediaSamples.length + extraSamples.length)).toEqual(Buffer.alloc(extraSamples.length));
    expect(result.subarray(track)).toEqual(clipBox('free', Buffer.alloc(input.readUInt32BE(track) - 8)));
  },
);

test.each([
  [4, [12, 8, 14, 15, 13], Buffer.from('c8efd0', 'hex')],
  [8, [129, 11, 232, 44, 71], Buffer.from('810be82c47', 'hex')],
  [16, [257, 18, 288, 63, 1025], Buffer.from('010100120120003f0401', 'hex')],
] as const)('blanks location samples in a %i-bit compact size table', (bits, [a, b, c, d, e], packed) => {
  const chunkLengths = [a, b + c, d + e];
  const gap = Buffer.from('gap');
  const extraSamples = Buffer.concat(chunkLengths.flatMap((length) => [Buffer.alloc(length, privateMetadata), gap]));
  const sizes = Buffer.concat([words(0, bits, 5), packed]);
  const input = makeClip({ extraSamples, extraTrack: (at) => locationTrack(words(0, 2, 1, 1, 1, 2, 2, 1),
    sizes, [at, at + a + gap.length, at + a + b + c + gap.length * 2], false, 'stz2') });
  const start = input.indexOf('mdat') + 4;
  const track = input.lastIndexOf('trak') - 4;
  const result = stripMetadata(Buffer.from(input), 'video/mp4');
  const expected = Buffer.concat(chunkLengths.flatMap((length) => [Buffer.alloc(length), gap]));
  expect(result?.length).toBe(input.length);
  expect(result?.subarray(start, start + mediaSamples.length)).toEqual(mediaSamples);
  expect(result?.subarray(start + mediaSamples.length, start + mediaSamples.length + extraSamples.length)).toEqual(expected);
  expect(result?.subarray(track)).toEqual(clipBox('free', Buffer.alloc(input.readUInt32BE(track) - 8)));
});

test('refuses a compact sample table with a 24-bit field size', () => {
  const sizes = Buffer.concat([words(0, 24, 1), Buffer.of(0, 0, 1)]);
  const input = makeClip({ extraSamples: Buffer.of(1),
    extraTrack: (at) => locationTrack(words(0, 1, 1, 1, 1), sizes, [at], false, 'stz2') });
  expect(stripMetadata(input, 'video/mp4')).toBeUndefined();
});

test.each([
  ['image/jpeg', jpegWithMetadata()], ['image/png', pngWithMetadata], ['image/webp', webpWithMetadata],
  ['video/mp4', makeClip({ metadata: true })], ['video/quicktime', makeClip({ brand: 'qt  ', metadata: true })],
] as const)('truncating %s at every byte never returns private metadata', (type, input) => {
  let refused = 0;
  for (let length = 0; length < input.length; length += 1) {
    const result = stripMetadata(Buffer.from(input.subarray(0, length)), type);
    if (result) expectNoUploadMetadata(result);
    else refused += 1;
  }
  expect(refused).toBeGreaterThan(0);
});

test.each(['moof', 'mvex'])('refuses fragmented clips with %s', (tag) => {
  const input = makeClip();
  if (tag === 'mvex') {
    const moov = input.indexOf('moov') - 4;
    input.writeUInt32BE(input.readUInt32BE(moov) + 8, moov);
  }
  expect(stripMetadata(Buffer.concat([input, clipBox(tag)]), 'video/mp4')).toBeUndefined();
});

test.each<[string, number, (at: number) => number[]]>([
  ['points into moov', 1, (at) => [at + privateMetadata.length + 8]],
  ['points outside the file', 20_000, (at) => [at]],
  ['counts the same bytes again and again', privateMetadata.length, (at) => Array<number>(500).fill(at)],
])('refuses a sample table that %s', (_problem, size, offsets) => {
  const input = makeClip({ extraSamples: privateMetadata,
    extraTrack: (at) => locationTrack(words(0, 1, 1, 1, 1), words(0, size, 1), offsets(at)) });
  expect(stripMetadata(input, 'video/mp4')).toBeUndefined();
});

test('handles 700,000 empty samples and 20,000 empty mdat boxes within the test timeout', () => {
  const count = 700_000;
  const sizes = Buffer.alloc(12 + count * 4);
  sizes.writeUInt32BE(count, 8);
  const clip = makeClip({ extraTrack: (at) => locationTrack(words(0, 1, 1, count, 1), sizes, [at]) });
  const input = Buffer.concat([clip, Buffer.alloc(20_000 * 8, clipBox('mdat'))]);
  const result = stripMetadata(input, 'video/mp4')!;
  expect(result.length).toBe(input.length);
  expect(result.indexOf('stsz')).toBe(-1);
});

test('handles a 12 MiB clip of empty boxes within the test timeout', () => {
  const input = Buffer.alloc(12 * 1024 * 1024, clipBox('junk'));
  const result = stripMetadata(input, 'video/mp4')!;
  expect(result.length).toBe(input.length);
  expect(result.equals(Buffer.alloc(input.length, clipBox('free')))).toBe(true);
});

test('handles a 4 MiB JPEG of empty segments within the test timeout', () => {
  const input = Buffer.concat([jpeg.subarray(0, 2), Buffer.alloc(4 * 1024 * 1024, jpegSegment(0xfe, Buffer.alloc(0))), jpeg.subarray(2)]);
  expect(stripMetadata(input, 'image/jpeg')?.equals(jpeg)).toBe(true);
});
