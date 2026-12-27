import { describe, expect, it } from "vitest";
import { headers, inlineScriptHashes, policy, sameOriginTape, withCsp } from "../../scripts/csp.mjs";

describe("the hosted demo's CSP (scripts/csp.mjs)", () => {
  it("hashes exactly the page's inline scripts and allows no inline script otherwise", () => {
    const html = '<html><head><meta charset="utf-8"><script>a()</script><script src="/x.js"></script></head></html>';
    const out = withCsp(html, "/dh-theme.js");
    const [hash] = inlineScriptHashes(html);
    expect(out).toContain(`script-src 'self' https://static.cloudflareinsights.com 'wasm-unsafe-eval' ${hash};`);
    expect(out.indexOf("Content-Security-Policy")).toBeLessThan(out.indexOf("<script"));
    expect(out).toContain('<script src="/dh-theme.js"></script>');
    expect(policy([])).not.toMatch(/script-src[^;]*unsafe-inline/);
    // Audit pack-argus-sightline-c530c629c4: a bare toThrow() passed for any error, not only the double-CSP guard.
    expect(() => withCsp(out, "/dh-theme.js")).toThrow("page already has a CSP <meta>");
  });

  // Audit pack-argus-sightline-c181de1853: `\bsrc=` matched inside `data-src=`, so such a script went unhashed and blocked.
  it("hashes an inline script whose other attributes end in src, and only a real src makes a script external", () => {
    const [inline] = inlineScriptHashes("<script>b()</script>");
    for (const tag of ['<script data-src="/x.js">', "<script id=a data-x-src='y'>"]) {
      expect(inlineScriptHashes(`${tag}b()</script>`), tag).toEqual([inline]);
    }
    for (const tag of ['<script src="/x.js">', '<script defer src="/x.js">', '<script type="module" src = "/x.js">', "<script\nsrc=/x.js>"]) {
      expect(inlineScriptHashes(`${tag}b()</script>`), tag).toEqual([]);
    }
  });

  it("names no other origin but the analytics script's and sandboxes the recorded files", () => {
    // The one other origin: the Cloudflare Web Analytics script the zone adds at the edge.
    expect(policy([]).replaceAll("https://static.cloudflareinsights.com", "")).not.toMatch(/https?:/);
    expect(headers("/data-tape")).toMatch(/\/data-tape\/\*\n {2}Content-Security-Policy: default-src 'none';[^\n]*sandbox/);
    expect(headers()).toContain("frame-ancestors 'none'");
    // Audit pack-argus-sightline-13a465e055: a bare toThrow() passed for any error, so a crash read as a refusal.
    const offSite = /^csp: NEXT_PUBLIC_SIGHTLINE_TAPE_URL must be a path on this site, not /;
    expect(() => sameOriginTape("https://example.com/tape")).toThrow(offSite);
    expect(sameOriginTape(undefined)).toBe("/data-tape");
    // Audit pack-argus-sightline-b87558fc67: the root made the tape's sandboxed _headers block `/*`, every page.
    for (const root of ["/", "/./", "/?x", "/#x", "/tape/.."]) expect(() => sameOriginTape(root), root).toThrow(/below the site root/);
    expect(sameOriginTape("/tape/")).toBe("/tape/");
    expect(sameOriginTape("/recordings/tape")).toBe("/recordings/tape");
    // Audit pack-argus-sightline-150f96a547: validation used the resolved path, but the raw input was returned.
    expect(sameOriginTape("data-tape")).toBe("/data-tape");
    expect(sameOriginTape("./data-tape")).toBe("/data-tape");
    expect(sameOriginTape("/data-tape?v=1")).toBe("/data-tape");
    expect(sameOriginTape("/x/../data-tape")).toBe("/data-tape");
    // Audit pack-argus-sightline-49118de04e: a browser reads a backslash as a slash, so these leave the site.
    for (const url of ["/\\evil.example/tape", "\\\\evil.example", "\\/evil.example", "//evil.example", "HTTPS://evil.example"]) {
      expect(() => sameOriginTape(url), url).toThrow(offSite);
    }
  });
});
