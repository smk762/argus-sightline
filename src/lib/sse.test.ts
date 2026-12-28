import { describe, expect, it } from "vitest";
import { readSse, splitSse } from "@/lib/sse";

describe("splitSse", () => {
  it("parses complete messages and keeps the partial tail", () => {
    const { messages, rest } = splitSse('event: start\ndata: {"job":"a","step":"qa"}\n\nevent: step\ndata: {"st');
    expect(messages).toEqual([{ event: "start", data: { job: "a", step: "qa" } }]);
    expect(rest).toBe('event: step\ndata: {"st');
  });

  it("handles CRLF, comments, multi-line data and a missing event name", () => {
    const { messages } = splitSse(": keepalive\r\n\r\ndata: one\r\ndata: two\r\n\r\n");
    expect(messages).toEqual([{ event: "message", data: "one\ntwo" }]);
  });

  it("keeps a CRLF split across chunks as one line break", () => {
    const first = splitSse("event: done\r");
    expect(first.messages).toEqual([]);
    const { messages } = splitSse(first.rest + "\ndata: {}\r\n\r\n");
    expect(messages).toEqual([{ event: "done", data: {} }]);
  });
});

describe("readSse", () => {
  it("reassembles messages split across chunks", async () => {
    const enc = new TextEncoder();
    const chunks = ["event: comm", 'and\ndata: {"index":1}\n', "\nevent: done\ndata: {}\n\n"];
    const body = new ReadableStream({
      start(c) {
        for (const ch of chunks) c.enqueue(enc.encode(ch));
        c.close();
      },
    });
    const out = [];
    for await (const m of readSse(new Response(body))) out.push(m);
    expect(out).toEqual([
      { event: "command", data: { index: 1 } },
      { event: "done", data: {} },
    ]);
  });

  it("cancels the body when the consumer stops early", async () => {
    let cancelled: unknown = "no";
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode("event: step\ndata: {}\n\n"));
        // left open: the server is still streaming
      },
      cancel(reason) {
        cancelled = reason;
      },
    });
    for await (const m of readSse(new Response(body))) {
      expect(m.event).toBe("step");
      break;
    }
    expect(cancelled).not.toBe("no");
  });
});

describe("readSse at end of stream", () => {
  const read = async (text: string) => {
    const out = [];
    for await (const m of readSse(new Response(text))) out.push(m);
    return out;
  };

  // Audit pack-argus-sightline-054e3fe95e: a `done` cut off mid-JSON was delivered as a string.
  it("drops a message the stream cut off", async () => {
    const start = "event: start\ndata: {}\n\n";
    for (const tail of ['event: done\ndata: {"job":"a","prod', "event: done\ndata: {}", "event: done\ndata: {}\n"]) {
      expect(await read(start + tail), JSON.stringify(tail)).toEqual([{ event: "start", data: {} }]);
    }
  });

  it("delivers a last message ended by any line ending", async () => {
    for (const nl of ["\n", "\r\n", "\r"]) {
      expect(await read(`event: done${nl}data: {}${nl}${nl}`), JSON.stringify(nl)).toEqual([{ event: "done", data: {} }]);
    }
  });
});
