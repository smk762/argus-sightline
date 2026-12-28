import { describe, expect, it } from "vitest";
import { sseBlocks } from "../../scripts/sse-blocks.mjs";

async function blocks(...chunks: string[]) {
  async function* body() {
    for (const c of chunks) yield new TextEncoder().encode(c);
  }
  const out: string[] = [];
  for await (const block of sseBlocks(body())) out.push(block);
  return out;
}

describe("sseBlocks", () => {
  // Audit pack-argus-sightline-37b1252f49: the recorder normalised each chunk alone, so a split CRLF ended the event.
  it("keeps a CRLF split across chunks as one line ending", async () => {
    expect(await blocks("event: done\r", "\ndata: {}\r", "\n\r", "\n")).toEqual(["event: done\ndata: {}"]);
  });

  it("takes any line ending, and drops a block the stream cut off", async () => {
    for (const nl of ["\n", "\r\n", "\r"]) {
      expect(await blocks(`data: 1${nl}${nl}data: 2${nl}`), JSON.stringify(nl)).toEqual(["data: 1"]);
      expect(await blocks(`data: 1${nl}${nl}`), JSON.stringify(nl)).toEqual(["data: 1"]);
    }
  });
});
