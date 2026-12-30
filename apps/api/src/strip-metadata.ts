import { Buffer } from 'node:buffer';
import { crc32 } from 'node:zlib';

function output(bytes: Buffer) {
  const out = Buffer.alloc(bytes.length + 64);
  let size = 0;
  return {
    keep(...parts: Buffer[]) {
      for (const part of parts) size += part.copy(out, size);
    },
    result: () => out.subarray(0, size),
  };
}

function orientationOf(tiff: Buffer) {
  const order = tiff.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') return 1;
  const u16 = (at: number) => order === 'II' ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
  const ifd = order === 'II' ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  for (let left = u16(ifd), at = ifd + 2; left > 0; left -= 1, at += 12) {
    if (u16(at) === 0x0112) return u16(at + 8);
  }
  return 1;
}

function onlyOrientation(exif: Buffer) {
  let value: number;
  try {
    value = orientationOf(exif);
  } catch {
    return;
  }
  if (value < 2 || value > 8) return;
  const tiff = Buffer.from('4d4d002a00000008000101120003000000010000000000000000', 'hex');
  tiff.writeUInt16BE(value, 18);
  return tiff;
}

function cleanJpeg(bytes: Buffer) {
  const { keep, result } = output(bytes);
  keep(bytes.subarray(0, 2));
  const starts = (at: number, text: string) => bytes.toString('latin1', at + 4, at + 4 + text.length) === text;
  // Skips what image decoders skip too: stray bytes, fill bytes, stuffed bytes and restart markers.
  const nextMarker = (at: number) => {
    for (;;) {
      at = bytes.indexOf(0xff, at);
      const marker = bytes[at + 1];
      if (at < 0 || marker === undefined) throw new Error('No end');
      if (marker === 0xff) at += 1;
      else if (marker === 0 || (marker >= 0xd0 && marker <= 0xd7)) at += 2;
      else return at;
    }
  };
  let sawExif = false;
  for (let at = nextMarker(2); ;) {
    const marker = bytes[at + 1]!;
    if (marker === 0xd9) {
      keep(bytes.subarray(at, at + 2));
      return result();
    }
    if (marker < 0xc0 || marker === 0xd8) throw new Error('Bad marker');
    const end = at + 2 + bytes.readUInt16BE(at + 2);
    if (end > bytes.length || end < at + 4) throw new Error('Truncated');
    const next = nextMarker(end);
    const app = marker >= 0xe0 && marker <= 0xef;
    if (marker === 0xe1 && !sawExif && starts(at, 'Exif\0\0')) {
      sawExif = true;
      const tiff = onlyOrientation(bytes.subarray(at + 10, end));
      if (tiff) keep(Buffer.from([0xff, 0xe1, 0, tiff.length + 8]), Buffer.from('Exif\0\0'), tiff);
    } else if ((!app && marker !== 0xfe) || (marker === 0xe0 && starts(at, 'JFIF\0'))
      || (marker === 0xe2 && starts(at, 'ICC_PROFILE\0')) || (marker === 0xee && starts(at, 'Adobe'))) {
      // The picture data follows its scan header, up to the next marker. After other segments such bytes are stray.
      keep(bytes.subarray(at, marker === 0xda ? next : end));
    }
    at = next;
  }
}

const pngKeep = ['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'cICP', 'mDCV', 'cLLI', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT'];

function cleanPng(bytes: Buffer) {
  const { keep, result } = output(bytes);
  keep(bytes.subarray(0, 8));
  let sawExif = false;
  for (let at = 8; ;) {
    const end = at + 12 + bytes.readUInt32BE(at);
    if (end > bytes.length) throw new Error('Truncated');
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (pngKeep.includes(type)) keep(bytes.subarray(at, end));
    // An uppercase first letter marks a chunk required for decoding.
    else if (type < 'a') throw new Error('Unknown critical chunk');
    if (type === 'eXIf' && !sawExif) {
      sawExif = true;
      const tiff = onlyOrientation(bytes.subarray(at + 8, end - 4));
      if (tiff) {
        const chunk = Buffer.concat([Buffer.from([0, 0, 0, tiff.length]), Buffer.from('eXIf'), tiff, Buffer.alloc(4)]);
        chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
        keep(chunk);
      }
    }
    if (type === 'IEND') return result();
    at = end;
  }
}

const webpKeep = ['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP'];

function cleanWebp(bytes: Buffer) {
  const { keep, result } = output(bytes);
  keep(bytes.subarray(0, 12));
  const fileEnd = 8 + bytes.readUInt32LE(4);
  if (fileEnd > bytes.length) throw new Error('Truncated');
  const extended = bytes.toString('latin1', 12, 16) === 'VP8X';
  let turned: Buffer | undefined;
  for (let at = 12; at < fileEnd;) {
    const size = bytes.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2);
    if (end > fileEnd) throw new Error('Truncated');
    const type = bytes.toString('latin1', at, at + 4);
    if (webpKeep.includes(type)) keep(bytes.subarray(at, end));
    if (type === 'EXIF' && extended && !turned) {
      const raw = bytes.subarray(at + 8, at + 8 + size);
      turned = onlyOrientation(raw.toString('latin1', 0, 6) === 'Exif\0\0' ? raw.subarray(6) : raw);
      if (turned) keep(Buffer.from('EXIF'), Buffer.from([turned.length, 0, 0, 0]), turned);
    }
    at = end;
  }
  const out = result();
  out.writeUInt32LE(out.length - 8, 4);
  if (extended) out[20] = (out[20]! & ~0x0c) | (turned ? 0x08 : 0);
  return out;
}

interface ClipBox {
  type: string;
  whole: Buffer;
  contents: Buffer;
}

export function* clipBoxes(bytes: Buffer): Generator<ClipBox> {
  for (let offset = 0; offset < bytes.length;) {
    const remaining = bytes.length - offset;
    // QuickTime may close a list of boxes with four zero bytes.
    if (remaining === 4 && bytes.readUInt32BE(offset) === 0) return;
    if (remaining < 8) throw new Error('Truncated box header');
    const shortSize = bytes.readUInt32BE(offset);
    const headerSize = shortSize === 1 ? 16 : 8;
    if (remaining < headerSize) throw new Error('Truncated box size');
    const boxSize = shortSize === 1 ? Number(bytes.readBigUInt64BE(offset + 8)) : shortSize || remaining;
    if (boxSize < headerSize || boxSize > remaining) throw new Error('Invalid box size');
    const whole = bytes.subarray(offset, offset + boxSize);
    yield { type: bytes.toString('latin1', offset + 4, offset + 8), whole, contents: whole.subarray(headerSize) };
    offset += boxSize;
  }
}

function inside(bytes: Buffer, ...path: string[]) {
  for (const type of path) {
    let found: Buffer | undefined;
    for (const box of clipBoxes(bytes)) {
      if (box.type === type) {
        found = box.contents;
        break;
      }
    }
    if (!found) throw new Error(`No ${type}`);
    bytes = found;
  }
  return bytes;
}

function blank(box: ClipBox) {
  box.whole.write('free', 4, 'latin1');
  box.contents.fill(0);
}

const clipKeep: Record<string, readonly string[] | undefined> = {
  moov: ['mvhd', 'trak'],
  trak: ['tkhd', 'edts', 'tapt', 'tref', 'mdia'],
  edts: ['elst'],
  tapt: ['clef', 'prof', 'enof'],
  mdia: ['mdhd', 'hdlr', 'minf'],
  minf: ['vmhd', 'smhd', 'hdlr', 'dinf', 'stbl'],
  dinf: ['dref'],
  stbl: ['stsd', 'stts', 'ctts', 'cslg', 'stss', 'stps', 'sdtp', 'stsc', 'stsz', 'stz2', 'stco', 'co64', 'sbgp', 'sgpd'],
  wave: ['frma', 'mp4a', 'esds', 'alac', 'dac3', 'dec3', 'damr', 'enda', '\0\0\0\0'],
};

// Inside a sample entry: the settings of the codec, colour and brightness, the shape of the picture, the speakers.
const sampleEntryKeep = [
  'avcC', 'hvcC', 'lhvC', 'vvcC', 'av1C', 'vpcC', 'apvC', 'dvcC', 'dvvC', 'dvwC', 'esds', 'd263',
  'colr', 'gama', 'chrm', 'clli', 'mdcv', 'SmDm', 'CoLL', 'cclv', 'amve', 'almo', 'fiel', 'pasp', 'clap', 'btrt',
  'wave', 'chan', 'chnl', 'alac', 'dfLa', 'dOps', 'dac3', 'dec3', 'dac4', 'dapa', 'damr', 'mhaC', 'pcmC',
];

// ponytail: Bytes in mdat that belong to no track and text inside picture or sound samples are not searched.
function cleanClip(file: Buffer) {
  let budget = file.length;

  function blankSamples(track: Buffer, moov: Buffer) {
    let runs: Buffer | undefined;
    let sizes: Buffer | undefined;
    let offsets: Buffer | undefined;
    let compact = false;
    let wide = false;
    for (const { type, contents } of clipBoxes(inside(track, 'mdia', 'minf', 'stbl'))) {
      if (type === 'stsc') runs = contents;
      if (type === 'stsz' || type === 'stz2') {
        sizes = contents;
        compact = type === 'stz2';
      }
      if (type === 'stco' || type === 'co64') {
        offsets = contents;
        wide = type === 'co64';
      }
    }
    if (!runs || !sizes || !offsets) throw new Error('No sample table');
    const indexStart = moov.byteOffset - file.byteOffset;
    const bits = compact ? sizes.readUInt8(7) : 32;
    if (compact && bits !== 4 && bits !== 8 && bits !== 16) throw new Error('Invalid compact sample size');
    const bytesPerSize = bits / 8;
    const fixed = compact ? 0 : sizes.readUInt32BE(4);
    let sample = 0;
    let run = 0;
    for (let chunk = 0; chunk < offsets.readUInt32BE(4); chunk += 1) {
      if (run + 1 < runs.readUInt32BE(4) && runs.readUInt32BE(8 + (run + 1) * 12) <= chunk + 1) run += 1;
      const samples = runs.readUInt32BE(12 + run * 12);
      const start = wide ? Number(offsets.readBigUInt64BE(8 + chunk * 8)) : offsets.readUInt32BE(8 + chunk * 4);
      let length = fixed * samples;
      if (!fixed) {
        for (let n = 0; n < samples; n += 1, sample += 1) {
          if (bits === 4) {
            // Two sizes share a byte, the high half first.
            const pair = sizes.readUInt8(12 + Math.floor(sample / 2));
            length += sample % 2 === 0 ? pair >> 4 : pair & 0x0f;
          } else {
            length += sizes.readUIntBE(12 + sample * bytesPerSize, bytesPerSize);
          }
        }
      }
      budget -= length;
      // Real samples lie outside moov and never add up to more than the file.
      if (budget < 0 || (start < indexStart + moov.length && start + length > indexStart)) throw new Error('Bad sample table');
      file.fill(0, start, start + length);
    }
  }

  function clean(bytes: Buffer, kept: readonly string[], moov?: Buffer) {
    for (const box of clipBoxes(bytes)) {
      if (box.type === 'moof' || box.type === 'mvex') throw new Error('Fragmented');
      if (!kept.includes(box.type)) {
        blank(box);
        continue;
      }
      if (box.type === 'trak') {
        const handler = inside(box.contents, 'mdia', 'hdlr').toString('latin1', 8, 12);
        if (handler !== 'vide' && handler !== 'soun') {
          blankSamples(box.contents, moov!);
          blank(box);
          continue;
        }
        const descriptions = inside(box.contents, 'mdia', 'minf', 'stbl', 'stsd');
        for (const entry of clipBoxes(descriptions.subarray(8))) {
          let childOffset = 28;
          if (handler === 'vide') {
            // The name of the encoder.
            entry.contents.fill(0, 42, 74);
            childOffset = 78;
          } else if (descriptions[0] === 0) {
            // QuickTime has two longer forms of a sound entry.
            const version = entry.contents.readUInt16BE(8);
            if (version === 1) childOffset += 16;
            if (version === 2) childOffset += 36;
          }
          clean(entry.contents.subarray(childOffset), sampleEntryKeep);
        }
      }
      if (['mvhd', 'tkhd', 'mdhd'].includes(box.type)) box.contents.fill(0, 4, box.contents[0] === 1 ? 20 : 12);
      if (box.type === 'hdlr') box.contents.fill(0, 24);
      if (box.type === 'dref') {
        // A data reference can hold the path of another file.
        for (const { contents } of clipBoxes(box.contents.subarray(8))) contents.fill(0, 4);
      }
      const children = clipKeep[box.type];
      if (children) clean(box.contents, children, moov ?? box.whole);
    }
  }

  clean(file, ['ftyp', 'moov', 'mdat']);
  return file;
}

/** The file with only what is needed to show it, or undefined when it cannot be read. A clip is changed in place. */
export function stripMetadata(bytes: Buffer, type: string): Buffer | undefined {
  try {
    switch (type) {
      case 'image/jpeg': return cleanJpeg(bytes);
      case 'image/png': return cleanPng(bytes);
      case 'image/webp': return cleanWebp(bytes);
      case 'video/mp4':
      case 'video/quicktime': return cleanClip(bytes);
    }
  } catch {
    return undefined;
  }
}
