// Audit pack-argus-sightline-8cd80392f6: the opsec gate read only the Markdown, so an imported image could carry GPS,
// a device serial or a home path into the public docs page. These run scripts/docs-pull.mjs itself, in a copy of the
// repo's layout, with GitHub's answers stubbed.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "docs-pull-"));
  cpSync(join(root, "scripts"), join(dir, "scripts"), { recursive: true });
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  mkdirSync(join(dir, "schema"));
  writeFileSync(join(dir, "schema/pins.json"), JSON.stringify({ survey: { repo: "o/survey", tag: "a".repeat(40) } }));
  mkdirSync(join(dir, "docs/survey"), { recursive: true });
  writeFileSync(join(dir, "docs/survey/README.md"), "the last import\n");
  writeFileSync(
    join(dir, "fetch-stub.mjs"),
    `import { readFileSync } from "node:fs";
     globalThis.fetch = async (url) => {
       if (String(url).endsWith("/docs/img/shot.bin".replace("bin", process.env.STUB_EXT)))
         return new Response(readFileSync(process.env.STUB_IMAGE));
       return new Response(String(url).endsWith("/README.md") ? "![shot](docs/img/shot." + process.env.STUB_EXT + ")\\n" : "# Doc\\n");
     };`,
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Imports docs whose README shows `image`. */
function pull(ext: string, image: Buffer) {
  writeFileSync(join(dir, "image"), image);
  const env = { ...process.env, CI: "", GITHUB_ACTIONS: "", OPSEC_DENYLIST: "", STUB_EXT: ext, STUB_IMAGE: join(dir, "image") };
  const args = ["--import", pathToFileURL(join(dir, "fetch-stub.mjs")).href, join(dir, "scripts/docs-pull.mjs")];
  const run = spawnSync(process.execPath, args, { cwd: dir, env, encoding: "utf8" });
  return { status: run.status, err: run.stderr, written: join(dir, `docs/survey/docs/img/shot.${ext}`) };
}

const HOME = "/home/" + "someone/shots/site.png"; // split so this file names no home path itself
const u32 = (n: number) => Buffer.from([n >>> 24, n >>> 16, n >>> 8, n]);
const u32le = (n: number) => Buffer.from(u32(n)).reverse();
const text = (s: string) => Buffer.from(s, "latin1");

// The gate doesn't verify checksums, so the CRCs are zero.
const chunk = (type: string, body: Buffer) => Buffer.concat([u32(body.length), text(type), body, u32(0)]);
const png = (...extra: Buffer[]) =>
  Buffer.concat([
    text("\x89PNG\r\n\x1a\n"),
    chunk("IHDR", Buffer.concat([u32(1), u32(1), Buffer.from([8, 0, 0, 0, 0])])),
    ...extra,
    chunk("IDAT", deflateSync(Buffer.from([0, 0]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);

const segment = (marker: number, body: Buffer) =>
  Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
const JFIF = segment(0xe0, text("JFIF\0\x01\x01\0\0\x01\0\x01\0\0"));
const jpeg = (...extra: Buffer[]) =>
  Buffer.concat([
    text("\xff\xd8"),
    JFIF,
    ...extra,
    segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]), // a stuffed byte and a restart marker
    text("\xff\xd9"),
  ]);

const riff = (type: string, body: Buffer) =>
  Buffer.concat([text(type), u32le(body.length), body, Buffer.alloc(body.length % 2)]);
const webp = (...extra: Buffer[]) => riff("RIFF", Buffer.concat([text("WEBP"), riff("VP8L", Buffer.alloc(5)), ...extra]));

const block = (label: number, ...subs: Buffer[]) =>
  Buffer.concat([Buffer.from([0x21, label]), ...subs.flatMap((s) => [Buffer.from([s.length]), s]), Buffer.from([0])]);
const gif = (...extra: Buffer[]) =>
  Buffer.concat([
    text("GIF89a"),
    Buffer.from([1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255]),
    ...extra,
    Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b]),
  ]);

const CLEAN: [string, string, Buffer][] = [
  ["PNG", "png", png(chunk("pHYs", Buffer.alloc(9)))],
  ["JPEG", "jpg", jpeg()],
  ["WebP", "webp", webp()],
  ["looping GIF", "gif", gif(block(0xff, text("NETSCAPE2.0"), Buffer.from([1, 0, 0])))],
];

const CARRIES: [string, string, Buffer, string][] = [
  ["EXIF in a PNG", "png", png(chunk("eXIf", text("MM\0*GPS"))), 'PNG chunk "eXIf"'],
  ["a home path in PNG text", "png", png(chunk("tEXt", text(`Source\0${HOME}`))), 'PNG chunk "tEXt"'],
  ["compressed PNG text", "png", png(chunk("zTXt", Buffer.concat([text("Source\0\0"), deflateSync(text(HOME))]))), 'PNG chunk "zTXt"'],
  ["bytes after a PNG", "png", Buffer.concat([png(), text(HOME)]), "data after the end"],
  ["EXIF in a JPEG", "jpg", jpeg(segment(0xe1, text("Exif\0\0MM\0*GPS"))), "JPEG APP1 segment"],
  ["IPTC in a JPEG", "jpg", jpeg(segment(0xed, text("Photoshop 3.0\0"))), "JPEG APP13 segment"],
  ["a JPEG comment", "jpg", jpeg(segment(0xfe, text(HOME))), "JPEG comment"],
  ["a reserved JPG segment in a JPEG", "jpg", jpeg(segment(0xc8, text(HOME))), "JPEG marker 0xc8"],
  ["XMP in a WebP", "webp", webp(riff("XMP ", text("<x:xmpmeta/>"))), 'WebP chunk "XMP "'],
  ["a chunk inside a WebP frame", "webp", webp(riff("ANMF", Buffer.concat([Buffer.alloc(16), riff("EXIF", text("GPS!"))]))), 'WebP chunk "EXIF"'],
  ["a GIF comment", "gif", gif(block(0xfe, text(HOME))), "GIF comment"],
  ["XMP in a GIF", "gif", gif(block(0xff, text("XMP DataXMP"), text("<x/>"))), 'GIF application block "XMP DataXMP"'],
  ["a file that is no image", "png", text(`<svg><!-- ${HOME} --></svg>`), "not a PNG, JPEG, WebP or GIF"],
  ["a truncated image", "png", png().subarray(0, 40), "can't be read to its end"],
];

describe("docs-pull's opsec gate over images", () => {
  it.each(CLEAN)("imports a clean %s", (_, ext, image) => {
    const run = pull(ext, image);
    expect(run.status, run.err).toBe(0);
    expect(readFileSync(run.written).equals(image)).toBe(true);
  });

  it.each(CARRIES)("refuses %s and keeps the last import", (_, ext, image, found) => {
    const run = pull(ext, image);
    expect(run.status).toBe(1);
    expect(run.err).toContain(`docs/img/shot.${ext}: image metadata: ${found}`);
    expect(existsSync(run.written)).toBe(false);
    expect(readFileSync(join(dir, "docs/survey/README.md"), "utf8")).toBe("the last import\n");
  });
});
