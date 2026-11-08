// ui-png.cjs — the PNG reading, comparing and writing of the screenshot checks, on Node core only
// (`zlib`), shared by the platform layers (stack/ui-web: facts UI-WEB-26, UI-WEB-28; stack/ui-react-native:
// UI-RN-19, UI-RN-32). Not a command: it is required, never run.
//
// `same` is exact: two images are equal only when they have the same size and every pixel has the same
// value, so the comparison is by decoded samples, never by file bytes (two encoders may compress one image
// into different bytes), and it has no tolerance. An image this reader cannot decode (an interlaced PNG, a
// damaged file) is equal to another only when the two files are byte for byte the same, so a doubt is
// never read as equality. `differingShare` is the share of pixels that differ between two images of the same size
// (the emulator leg, UI-RN-32); `compare` is the bounded comparison of the screenshot checks (UI-WEB-28), built on
// the same pixel walk. `crop` cuts a rectangle out of an image.

'use strict';

const zlib = require('zlib');

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Samples per pixel by colour type: grey, RGB, palette index, grey + alpha, RGBA.
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const VALID_DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };

class PngError extends Error {}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

// Returns {width, height, bitDepth, colorType, interlaced, palette, trns, rows: [Buffer]} with the
// scanlines unfiltered. Throws PngError on a damaged file.
function decode(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < SIGNATURE.length || !buf.subarray(0, 8).equals(SIGNATURE)) throw new PngError('not a PNG file');
  let pos = 8;
  let header = null;
  let palette = null;
  let trns = null;
  const idat = [];
  let ended = false;
  while (pos + 12 <= buf.length && !ended) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    if (pos + 12 + len > buf.length) throw new PngError(`chunk ${type} is truncated`);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (crc32(buf.subarray(pos + 4, pos + 8 + len)) !== buf.readUInt32BE(pos + 8 + len)) throw new PngError(`chunk ${type} has a bad checksum`);
    if (type === 'IHDR') {
      if (len !== 13) throw new PngError('bad IHDR');
      header = {
        width: data.readUInt32BE(0), height: data.readUInt32BE(4), bitDepth: data[8], colorType: data[9],
        interlaced: data[12] === 1,
      };
    } else if (type === 'PLTE') palette = Buffer.from(data);
    else if (type === 'tRNS') trns = Buffer.from(data);
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') ended = true;
    pos += 12 + len;
  }
  if (header === null) throw new PngError('no IHDR');
  if (!ended) throw new PngError('no IEND');
  if (!(header.colorType in CHANNELS) || !VALID_DEPTHS[header.colorType].includes(header.bitDepth)) throw new PngError('unsupported colour type or bit depth');
  if (header.width === 0 || header.height === 0) throw new PngError('empty image');
  if (header.interlaced) return { ...header, palette, trns, rows: null };

  const bitsPerPixel = CHANNELS[header.colorType] * header.bitDepth;
  const stride = Math.ceil((header.width * bitsPerPixel) / 8);
  const bpp = Math.max(1, bitsPerPixel >> 3);
  let raw;
  try { raw = zlib.inflateSync(Buffer.concat(idat)); } catch (e) { throw new PngError(`bad image data: ${e.message}`); }
  if (raw.length !== (stride + 1) * header.height) throw new PngError('image data has the wrong length');
  const rows = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < header.height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let add;
      if (filter === 0) add = 0;
      else if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        add = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      } else throw new PngError(`unknown filter type ${filter}`);
      line[i] = (line[i] + add) & 0xff;
    }
    rows.push(line);
    prev = line;
  }
  return { ...header, palette, trns, rows };
}

// True when the two images (buffers of PNG files) are the same size and every pixel is the same value.
function same(a, b) {
  let x;
  let y;
  try { x = decode(a); y = decode(b); } catch (_) { return Buffer.compare(a, b) === 0; }
  if (x.rows === null || y.rows === null) return Buffer.compare(a, b) === 0;
  if (x.width !== y.width || x.height !== y.height || x.bitDepth !== y.bitDepth || x.colorType !== y.colorType) return false;
  if (!equalOrBothNull(x.palette, y.palette) || !equalOrBothNull(x.trns, y.trns)) return false;
  // Rows of a pixel width that is not a multiple of 8 bits end in padding bits; they carry no pixel.
  const usedBits = x.width * CHANNELS[x.colorType] * x.bitDepth;
  const full = usedBits >> 3;
  const rest = usedBits & 7;
  const mask = rest === 0 ? 0 : (0xff << (8 - rest)) & 0xff;
  for (let r = 0; r < x.height; r++) {
    const p = x.rows[r];
    const q = y.rows[r];
    if (Buffer.compare(p.subarray(0, full), q.subarray(0, full)) !== 0) return false;
    if (rest !== 0 && (p[full] & mask) !== (q[full] & mask)) return false;
  }
  return true;
}

function equalOrBothNull(p, q) {
  if (p === null || q === null) return p === q;
  return p.equals(q);
}

// The pixel at (x, y) as [r, g, b, a], each 0..255 (a 16-bit sample is cut to its high byte).
function pixelAt(img, x, y) {
  const depth = img.bitDepth;
  const ch = CHANNELS[img.colorType];
  const row = img.rows[y];
  const sample = (c) => {
    const idx = x * ch + c;
    if (depth === 8) return row[idx];
    if (depth === 16) return row[idx * 2];
    const bit = idx * depth;
    const v = (row[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
    return img.colorType === 3 ? v : Math.round((v * 255) / ((1 << depth) - 1));
  };
  if (img.colorType === 0) { const g = sample(0); return [g, g, g, 255]; }
  if (img.colorType === 4) { const g = sample(0); return [g, g, g, sample(1)]; }
  if (img.colorType === 2) return [sample(0), sample(1), sample(2), 255];
  if (img.colorType === 6) return [sample(0), sample(1), sample(2), sample(3)];
  const i = sample(0);
  const p = img.palette || Buffer.alloc(0);
  return [p[i * 3] || 0, p[i * 3 + 1] || 0, p[i * 3 + 2] || 0, img.trns && i < img.trns.length ? img.trns[i] : 255];
}

function encodeRgba(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// A difference image of two images: the size of the larger one, a pixel that differs (or lies outside
// the smaller image) in red, a pixel that is the same as a faded copy of the first image. Returns null
// when either image cannot be decoded, so a report never fails on the picture of a failure.
function diff(a, b) {
  let x;
  let y;
  try { x = decode(a); y = decode(b); } catch (_) { return null; }
  if (x.rows === null || y.rows === null) return null;
  const width = Math.max(x.width, y.width);
  const height = Math.max(x.height, y.height);
  const out = Buffer.alloc(width * height * 4);
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const inA = c < x.width && r < x.height;
      const inB = c < y.width && r < y.height;
      const pa = inA ? pixelAt(x, c, r) : null;
      const pb = inB ? pixelAt(y, c, r) : null;
      const equal = pa !== null && pb !== null && pa.every((v, i) => v === pb[i]);
      const o = (r * width + c) * 4;
      if (equal) {
        // Faded: halfway to white, so the red stands out.
        out[o] = (pa[0] + 255) >> 1; out[o + 1] = (pa[1] + 255) >> 1; out[o + 2] = (pa[2] + 255) >> 1; out[o + 3] = 255;
      } else {
        out[o] = 255; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 255;
      }
    }
  }
  return encodeRgba(width, height, out);
}

// The one pixel walk of the tolerant measures: for two images of the same size, how many pixels differ at all
// and the largest difference of any channel (0..255); null when the sizes differ or either image cannot be
// decoded, so a capture of another size is a difference whatever the tolerance (UI-RN-32, UI-WEB-28) and a
// doubt is never read as equality.
function measure(a, b) {
  let x;
  let y;
  try { x = decode(a); y = decode(b); } catch (_) { return null; }
  if (x.rows === null || y.rows === null || x.width !== y.width || x.height !== y.height) return null;
  let pixels = 0;
  let maxDelta = 0;
  for (let r = 0; r < x.height; r++) {
    for (let c = 0; c < x.width; c++) {
      const pa = pixelAt(x, c, r);
      const pb = pixelAt(y, c, r);
      let differs = false;
      for (let i = 0; i < 4; i++) {
        const d = Math.abs(pa[i] - pb[i]);
        if (d > 0) differs = true;
        if (d > maxDelta) maxDelta = d;
      }
      if (differs) pixels++;
    }
  }
  return { pixels, maxDelta, total: x.width * x.height };
}

// The share (0..1) of pixels that differ between two images of the same size, or null (see measure).
function differingShare(a, b) {
  const m = measure(a, b);
  return m === null ? null : m.pixels / m.total;
}

// The bounded comparison of the screenshot checks (UI-WEB-28): the images are equal when they have the same size,
// every channel of every pixel differs by at most `channelTolerance` levels (an integer 0..255) and at most the
// share `pixelTolerance` (0..1) of the pixels differ at all. Both 0 is the exact comparison of `same`. Returns
// { equal, maxDelta, pixels }; the last two are null for a difference of size or an image that cannot be decoded,
// which is a difference whatever the tolerance (two undecodable files are equal only as the same bytes).
function compare(a, b, tolerance) {
  const { channelTolerance, pixelTolerance } = tolerance || {};
  if (!Number.isInteger(channelTolerance) || channelTolerance < 0 || channelTolerance > 255) {
    throw new RangeError(`channelTolerance must be an integer from 0 to 255, got ${JSON.stringify(channelTolerance)}`);
  }
  if (typeof pixelTolerance !== 'number' || !(pixelTolerance >= 0 && pixelTolerance <= 1)) {
    throw new RangeError(`pixelTolerance must be a number from 0 to 1, got ${JSON.stringify(pixelTolerance)}`);
  }
  const exact = channelTolerance === 0 && pixelTolerance === 0;
  if (exact && same(a, b)) return { equal: true, maxDelta: 0, pixels: 0 };
  const m = measure(a, b);
  if (m === null) return { equal: same(a, b), maxDelta: null, pixels: null };
  // Both tolerances 0: the exact rule (same) already said no, so a difference of encoding stays a difference.
  const equal = !exact && m.maxDelta <= channelTolerance && m.pixels / m.total <= pixelTolerance;
  return { equal, maxDelta: m.maxDelta, pixels: m.pixels };
}

// The one validation of the two tolerance keys of a layer's config (UI-WEB-3, UI-RN-3): returns the complaint for a
// `value` that is not valid for `key` ('channelTolerance' or 'pixelTolerance'), or null. The message names the key.
function toleranceKeyError(key, value) {
  if (key === 'channelTolerance') {
    return Number.isInteger(value) && value >= 0 && value <= 255 ? null : `config: key "channelTolerance" must be an integer from 0 to 255, got ${JSON.stringify(value)}`;
  }
  if (key === 'pixelTolerance') {
    return typeof value === 'number' && value >= 0 && value <= 1 ? null : `config: key "pixelTolerance" must be a number from 0 to 1, got ${JSON.stringify(value)}`;
  }
  throw new RangeError(`not a tolerance key: ${key}`);
}

// The rectangle [left, left+width) x [top, top+height) of an image as a new PNG; the rectangle is cut to the
// image, and an empty result is a PngError. An interlaced or undecodable image is a PngError too.
function crop(buf, left, top, width, height) {
  const img = decode(buf);
  if (img.rows === null) throw new PngError('an interlaced PNG cannot be cropped');
  const x0 = Math.max(0, Math.floor(left));
  const y0 = Math.max(0, Math.floor(top));
  const x1 = Math.min(img.width, Math.ceil(left + width));
  const y1 = Math.min(img.height, Math.ceil(top + height));
  if (x1 <= x0 || y1 <= y0) throw new PngError('the rectangle lies outside the image');
  const out = Buffer.alloc((x1 - x0) * (y1 - y0) * 4);
  for (let r = y0; r < y1; r++) {
    for (let c = x0; c < x1; c++) out.set(pixelAt(img, c, r), ((r - y0) * (x1 - x0) + (c - x0)) * 4);
  }
  return encodeRgba(x1 - x0, y1 - y0, out);
}

module.exports = { PngError, decode, same, diff, encodeRgba, differingShare, compare, toleranceKeyError, crop };
