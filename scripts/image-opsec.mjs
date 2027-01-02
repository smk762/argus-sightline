// The opsec gate's image half (scripts/docs-pull.mjs, src/lib/opsec.test.ts): what an image file carries besides its
// pixels. EXIF, XMP and IPTC blocks, comments, text chunks and ICC profiles can name a place, a device, a person or a
// path, often compressed, so none is read and judged: any of them refuses the file. Each format is walked block by
// block against a list of what drawing needs, and a block not on it, bytes after the end, or a file that doesn't
// parse is refused too. The pixels themselves are not checked: look at a new image before importing it.

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_CHUNKS = new Set(
  "IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB cICP sBIT bKGD hIST pHYs acTL fcTL fdAT".split(" "),
);
const WEBP_CHUNKS = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF"]);
const GIF_LOOP_APPS = new Set(["NETSCAPE2.0", "ANIMEXTS1.0"]);

/** A block's type for a message: file bytes, so anything unprintable is escaped. @param {string} s */
const show = (s) => JSON.stringify(s);

/** @param {Buffer} buf @param {number} at @param {number} n */
function need(buf, at, n) {
  if (at + n > buf.length) throw new RangeError("the file ends inside a block");
}

/** @param {Buffer} buf @returns {string[]} */
function png(buf) {
  const found = [];
  let at = PNG_MAGIC.length;
  for (;;) {
    need(buf, at, 12);
    const size = buf.readUInt32BE(at);
    const type = buf.toString("latin1", at + 4, at + 8);
    need(buf, at, 12 + size);
    if (!PNG_CHUNKS.has(type)) found.push(`PNG chunk ${show(type)}`);
    at += 12 + size;
    if (type === "IEND") break;
  }
  if (at < buf.length) found.push("data after the end of the image");
  return found;
}

/** @param {Buffer} buf @returns {string[]} */
function jpeg(buf) {
  const found = [];
  let at = 2;
  for (;;) {
    need(buf, at, 2);
    if (buf[at] !== 0xff) throw new RangeError("a marker was expected");
    const marker = buf[at + 1];
    if (marker === 0xff) {
      at++; // fill byte
      continue;
    }
    if (marker === 0xd9) {
      at += 2;
      break;
    }
    need(buf, at, 4);
    const size = buf.readUInt16BE(at + 2);
    if (size < 2) throw new RangeError("a segment is too short");
    need(buf, at + 2, size);
    const body = buf.subarray(at + 4, at + 2 + size);
    if (marker === 0xfe) found.push("JPEG comment");
    else if (marker >= 0xe0 && marker <= 0xef) {
      // JFIF's density header with no thumbnail, and Adobe's colour transform, are all a decoder reads.
      const jfif = marker === 0xe0 && body.length === 14 && body.toString("latin1", 0, 5) === "JFIF\0";
      const adobe = marker === 0xee && body.length === 12 && body.toString("latin1", 0, 5) === "Adobe";
      if (!jfif && !adobe) found.push(`JPEG APP${marker - 0xe0} segment`);
    } else if (
      !(
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf) ||
        marker === 0xc4 ||
        marker === 0xdb ||
        marker === 0xdd ||
        marker === 0xda
      )
    ) {
      found.push(`JPEG marker 0x${marker.toString(16)}`);
    }
    at += 2 + size;
    if (marker === 0xda) {
      // Entropy-coded data runs to the next marker; 0xff00 is a stuffed byte and 0xffd0-0xffd7 are restarts.
      for (; ; at++) {
        need(buf, at, 2);
        const next = buf[at + 1];
        if (buf[at] === 0xff && next !== 0x00 && !(next >= 0xd0 && next <= 0xd7)) break;
      }
    }
  }
  if (at < buf.length) found.push("data after the end of the image");
  return found;
}

/** The chunks in `buf` from `at` to its end. @param {Buffer} buf @param {number} at @returns {string[]} */
function riffChunks(buf, at) {
  const found = [];
  while (at < buf.length) {
    need(buf, at, 8);
    const type = buf.toString("latin1", at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    const padded = size + (size % 2);
    need(buf, at + 8, padded);
    if (!WEBP_CHUNKS.has(type)) found.push(`WebP chunk ${show(type)}`);
    // An animation frame is a 16-byte header, then chunks of its own.
    if (type === "ANMF") found.push(...riffChunks(buf.subarray(at + 8, at + 8 + size), 16));
    at += 8 + padded;
  }
  return found;
}

/** @param {Buffer} buf @returns {string[]} */
function webp(buf) {
  const end = 8 + buf.readUInt32LE(4);
  need(buf, 0, end);
  const found = riffChunks(buf.subarray(0, end), 12);
  if (end < buf.length) found.push("data after the end of the image");
  return found;
}

/** @param {Buffer} buf @returns {string[]} */
function gif(buf) {
  const found = [];
  /** Past a colour table, if the flags say there is one. @param {number} flags */
  const table = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  /** The offset past a run of sub-blocks. @param {number} at */
  const skip = (at) => {
    for (;;) {
      need(buf, at, 1);
      const size = buf[at];
      at += 1 + size;
      if (size === 0) return at;
    }
  };
  need(buf, 0, 13);
  let at = 13 + table(buf[10]);
  for (;;) {
    need(buf, at, 1);
    const block = buf[at];
    if (block === 0x3b) {
      at++;
      break;
    }
    if (block === 0x2c) {
      need(buf, at, 11);
      at = skip(at + 11 + table(buf[at + 9])); // descriptor, colour table, LZW code size
    } else if (block === 0x21) {
      need(buf, at, 3);
      const label = buf[at + 1];
      const app = label === 0xff ? buf.toString("latin1", at + 3, at + 3 + buf[at + 2]) : "";
      if (label === 0xfe) found.push("GIF comment");
      else if (label === 0xff && !GIF_LOOP_APPS.has(app)) found.push(`GIF application block ${show(app)}`);
      else if (label !== 0xff && label !== 0xf9) found.push(`GIF extension 0x${label.toString(16)}`);
      at = skip(at + 2);
    } else throw new RangeError("an unknown block");
  }
  if (at < buf.length) found.push("data after the end of the image");
  return found;
}

/**
 * What an image carries that drawing it doesn't need, one description each; empty when it is clean. The format comes
 * from the content, not the file's name.
 * @param {Buffer} buf
 * @returns {string[]}
 */
export function imageFindings(buf) {
  const head = buf.toString("latin1", 0, 12);
  const walk = buf.subarray(0, 8).equals(PNG_MAGIC)
    ? png
    : head.startsWith("\xff\xd8")
      ? jpeg
      : head.startsWith("RIFF") && head.slice(8) === "WEBP"
        ? webp
        : /^GIF8[79]a/.test(head)
          ? gif
          : null;
  if (!walk) return ["not a PNG, JPEG, WebP or GIF"];
  try {
    return [...new Set(walk(buf))];
  } catch (e) {
    if (e instanceof RangeError) return [`can't be read to its end: ${e.message}`];
    throw e;
  }
}
