// scripts/record-tape.mjs against a stub survey API. The stub fails the second step, so nothing is written.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../scripts/record-tape.mjs", import.meta.url));
const pins = JSON.parse(readFileSync(new URL("../../schema/pins.json", import.meta.url), "utf8"));
let server: Server | undefined;
afterEach(() => server?.close());

/** Runs the recorder against an API whose `run` stream arrives as `chunks`; resolves with what it printed to stderr. */
async function record(chunks: string[]): Promise<string> {
  server = createServer(async (req, res) => {
    const json = (body: unknown) => res.end(JSON.stringify(body));
    if (req.url === "/health") return json({ read_only: false, version: pins.survey.version });
    if (req.url === "/inputs") return json({ points: ["usgs-3dep/site.laz"], vectors: ["usgs-3dep/pile.geojson", "usgs-3dep/xs1.geojson"] });
    if (req.url === "/jobs/usgs-3dep/run") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const chunk of chunks) {
        res.write(chunk);
        await new Promise((r) => setTimeout(r, 50)); // so each arrives as its own read
      }
      return res.end();
    }
    res.statusCode = 500;
    res.end("stop here");
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const env = { ...process.env, ARGUS_SURVEY_URL: url, SURVEY_COMMIT: pins.survey.tag };
  return new Promise((resolve) => execFile(process.execPath, [SCRIPT], { env }, (_, __, stderr) => resolve(stderr)));
}

describe("record-tape", () => {
  // Audit pack-argus-sightline-37b1252f49: a CRLF split across chunks read as a blank line and broke the event in two.
  it("reads a CRLF stream split between the CR and the LF", async () => {
    const stderr = await record(["event: done\r", "\ndata: {}\r\n\r\n"]);
    // Past the run step: it read `done`, and went on to the next step, which the stub refuses.
    expect(stderr).toMatch(/volume: HTTP 500/);
  });
});
