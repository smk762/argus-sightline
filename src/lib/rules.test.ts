// Shape checks for the "Must never happen" rules (INVARIANTS.md, and CLAUDE.md's gaps) that a grep can hold.
// Each is deliberately narrow: it catches the obvious breach, and a failure means "ask first", not "the rule allows this".
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

/** Source files under `dir` (posix paths from the repo root), tests and generated types left out. */
function sources(dir: string): string[] {
  return readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name))
    .map((e) => relative(root, join(e.parentPath, e.name)).split(sep).join("/"))
    .filter((f) => !f.startsWith("src/lib/generated/"))
    .sort();
}

describe("dependencies", () => {
  it("are only the ones INVARIANTS.md lists; a new one needs the owner's yes first", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(Object.keys(pkg.dependencies).sort()).toEqual(
      ["@dragonhound/argus-cortex", "copc", "laz-perf", "maplibre-gl", "marked", "next", "react", "react-dom", "three"].sort(),
    );
  });
});

describe("no server-side proxy", () => {
  it("has no route handler but the docs image route, and no rewrites", () => {
    const routes = sources("src/app").filter((f) => /\/route(\.live)?\.ts$/.test(f));
    expect(routes).toEqual(["src/app/docs/survey/img/[name]/route.live.ts"]);
    expect(read("src/app/docs/survey/img/[name]/route.live.ts")).not.toMatch(/\bfetch\(|surveyUrl/);
    expect(read("next.config.ts")).not.toMatch(/\brewrites\b/);
    expect(read("src/proxy.live.ts")).not.toMatch(/\bfetch\(|NextResponse\.rewrite|surveyUrl/);
  });
});

/** Whether a file's code (comments blanked) reads `process.env`. */
const readsEnv = (src: string, tsx = true) => /process\.env\b/.test(stripComments(src, tsx));
/** Whether a file's code (comments blanked) calls geo.ts's measures. */
const measures = (src: string, tsx = true) => /\b(lineLength|ringArea)\b/.test(stripComments(src, tsx));

describe("config", () => {
  it("is never read at module scope", () => {
    const moduleScope = /^(export\s+)?(const|let|var)\s+[^=(]+=\s*(runtimeConfig|surveyUrl)\(\)/m;
    for (const f of sources("src")) expect(moduleScope.test(read(f)), f).toBe(false);
  });

  it("comes from process.env only in demo.ts (build-time), runtimeConfig.ts and the live proxy", () => {
    const readers = sources("src").filter((f) => readsEnv(read(f), f.endsWith(".tsx")));
    expect(readers).toEqual(["src/lib/demo.ts", "src/lib/runtimeConfig.ts", "src/proxy.live.ts"]);
  });
});

describe("geo.ts", () => {
  it("measures only where the UI draws (≈ figures), never in the API client or a deliverable", () => {
    const users = sources("src").filter((f) => f !== "src/lib/geo.ts" && measures(read(f), f.endsWith(".tsx")));
    expect(users).toEqual(["src/components/workspace/MapView.tsx", "src/components/workspace/panels/measure.tsx"]);
  });
});

// Audit packs pack-argus-sightline-48ae51ed83 and pack-argus-sightline-b064e625ff: these two rules read the raw text,
// so a comment naming ringArea, or process.env in a block or trailing comment, counted as code.
describe("the config and geo.ts rules read code, not comments", () => {
  it("skip a mention in a block, trailing or doc comment, and still find a real use", () => {
    for (const src of ["a(); // process.env.X", "/* process.env.X */ a();", "/**\n * reads process.env\n */\na();"]) expect(readsEnv(src), src).toBe(false);
    for (const src of ["a(); // see ringArea", "/** lineLength, approximately */ a();"]) expect(measures(src), src).toBe(false);
    expect(readsEnv("const x = process.env.X;")).toBe(true);
    expect(measures("const m = ringArea(r);")).toBe(true);
  });
});

/**
 * A page-wide key listener: on window, document, globalThis or self, or a bare `addEventListener(` (the global one).
 * A listener on an element (`canvas.addEventListener`) is that element's own and isn't one.
 */
const KEY_LISTENER = /(?:\b(?:window|document|globalThis|self)\.|(?<![\w$.]))addEventListener\(\s*["']key(?:down|up|press)["']\s*,\s*/g;
/** A function's head, `(e: T) => {`, `e => {` or `function name(e) {`, capturing its first parameter. */
const FN_HEAD = /^(?:async\s+)?(?:\(\s*([A-Za-z_$][\w$]*)[^)]*\)|([A-Za-z_$][\w$]*))\s*=>\s*\{|^(?:async\s+)?function\b[^(]*\(\s*([A-Za-z_$][\w$]*)[^)]*\)\s*\{/;
/** A handler passed by name: `addEventListener("keydown", onKey)`. */
const HANDLER_NAME = /^([A-Za-z_$][\w$]*)\s*[,)]/;
/** Where a named function is declared: `const onKey = ` (the head follows) or `function onKey(` (the head starts here). */
const DECLARATION = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*|\bfunction\s+([A-Za-z_$][\w$]*)\s*(?=\()/g;

/** The function whose head starts `text`, as its first parameter and its code from the opening brace on. */
function fnAt(text: string): { param: string; body: string } | null {
  const m = FN_HEAD.exec(text);
  const param = m && (m[1] ?? m[2] ?? m[3]);
  return m && param ? { param, body: text.slice(m[0].length) } : null;
}

/**
 * Each page-wide key listener in `src` as its event parameter and the handler's code from its opening brace on, for
 * an inline arrow or function or a handler named there and declared in the same file. A handler this can't find is
 * `null`, which fails the rule rather than skipping it. Every pattern is a literal: nothing from `src` becomes a regex.
 */
function keyHandlers(src: string): ({ param: string; body: string } | null)[] {
  const declarations = [...src.matchAll(DECLARATION)];
  return [...src.matchAll(KEY_LISTENER)].map((reg) => {
    const rest = src.slice(reg.index + reg[0].length);
    const name = HANDLER_NAME.exec(rest)?.[1];
    if (!name) return fnAt(rest);
    const matches = declarations.filter((d) => (d[1] ?? d[2]) === name);
    // Nearest matching declaration before the registration, or a later hoisted `function` declaration.
    const chosen =
      matches.filter((d) => d.index < reg.index).at(-1) ??
      matches.find((d) => d.index > reg.index && Boolean(d[2]));
    if (!chosen) return null;
    return fnAt(src.slice(chosen[1] ? chosen.index + chosen[0].length : chosen.index));
  });
}

/** Whether a handler's first statement returns early on an editable target. */
const guardsFirst = (h: { param: string; body: string } | null) =>
  !!h && h.body.trimStart().startsWith(`if (isEditable(${h.param}.target)) return;`);

// Audit pack-argus-sightline-883adf9b24: the guard used to count anywhere in the file, even outside the handler.
describe("map shortcuts", () => {
  it("skip editable targets first, in every page-wide key listener", () => {
    const listeners = sources("src").filter((f) => read(f).match(KEY_LISTENER) !== null);
    expect(listeners.length).toBeGreaterThan(0);
    for (const f of listeners) {
      const handlers = keyHandlers(code(f));
      expect(handlers.length, f).toBeGreaterThan(0);
      for (const h of handlers) expect(guardsFirst(h), `${f}: ${h?.body.slice(0, 80) ?? "handler not found"}`).toBe(true);
    }
  });

  it("finds the guard only as the handler's first statement", () => {
    const ok = [
      `const onKey = (e: KeyboardEvent) => {\n  if (isEditable(e.target)) return;\n  go(); };\nwindow.addEventListener("keydown", onKey);`,
      `document.addEventListener("keyup", (ev) => {\n if (isEditable(ev.target)) return; go(); });`,
      `function onKey(e) { if (isEditable(e.target)) return; go(); }\nwindow.addEventListener('keydown', onKey);`,
      // Audit pack-argus-sightline-4e79ab726a: a bare-parameter arrow and an anonymous function read as "not found".
      `window.addEventListener("keydown", e => {\n  if (isEditable(e.target)) return; go(); });`,
      `document.addEventListener("keydown", function (ev) { if (isEditable(ev.target)) return; go(); });`,
      `const on$Key = e => { if (isEditable(e.target)) return; go(); };\nwindow.addEventListener("keydown", on$Key);`,
    ];
    const bad = [
      // The guard elsewhere in the file.
      `function other(e) { if (isEditable(e.target)) return; }\nwindow.addEventListener("keydown", (e) => { go(); });`,
      // The guard after a side effect.
      `const onKey = (e) => { go(); if (isEditable(e.target)) return; };\nwindow.addEventListener("keydown", onKey);`,
      // The guard after a side effect, in a bare-parameter arrow.
      `window.addEventListener("keydown", e => { go(); if (isEditable(e.target)) return; });`,
      // A handler declared somewhere this can't see.
      `import { onKey } from "./keys";\nwindow.addEventListener("keydown", onKey);`,
      // Audit pack-argus-sightline-90aba02ab4: page-wide listeners on other receivers were never found, so never failed.
      `globalThis.addEventListener("keydown", (e) => { go(); });`,
      `self.addEventListener("keyup", (e) => { go(); });`,
      `addEventListener("keydown", (e) => { go(); });`,
      // Audit pack-argus-sightline-95bed20286: a reused handler name resolved to the first declaration in the file.
      `const onKey = (e) => { if (isEditable(e.target)) return; go(); };\nwindow.addEventListener("keydown", onKey);\nconst onKey = (e) => { go(); };\nwindow.addEventListener("keydown", onKey);`,
    ];
    // A listener on an element is not page-wide.
    expect(keyHandlers(`canvas.addEventListener("keydown", (e) => { go(); });`)).toEqual([]);
    for (const src of ok) expect(keyHandlers(src).every(guardsFirst), src).toBe(true);
    for (const src of bad) {
      const handlers = keyHandlers(src);
      expect(handlers.length > 0 && !handlers.every(guardsFirst), src).toBe(true);
    }
  });
});

/**
 * `text` with its comments blanked (newlines kept), so a rule reads what runs, not what is explained. The comments are
 * the ones TypeScript's parser finds, so a `//` or `/*` inside a string, a template or a regex stays code.
 */
function stripComments(text: string, tsx = true): string {
  const file = ts.createSourceFile("x", text, ts.ScriptTarget.Latest, false, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const comments = new Map<number, number>();
  const visit = (node: ts.Node) => {
    for (const r of ts.getLeadingCommentRanges(text, node.pos) ?? []) comments.set(r.pos, r.end);
    for (const r of ts.getTrailingCommentRanges(text, node.end) ?? []) comments.set(r.pos, r.end);
    for (const child of node.getChildren(file)) visit(child);
  };
  visit(file);
  let out = text;
  for (const [start, end] of comments) out = out.slice(0, start) + out.slice(start, end).replace(/[^\n]/g, " ") + out.slice(end);
  return out;
}

/** A source file's code with its comments blanked: see stripComments. */
const code = (f: string) => stripComments(read(f), f.endsWith(".tsx"));

// Audit pack-argus-sightline-d510a5b55f: a regex stripper took the `//` in "a//b" for a comment and blanked the rest of
// the line, so a rule could miss code after it.
describe("stripComments (what the rules below read)", () => {
  it("blanks line and block comments and keeps the lines", () => {
    expect(stripComments("a(); // Math.sin\n/* Math.cos\n */ b();")).toBe("a();            \n           \n    b();");
  });

  it("keeps a `//` or `/*` inside a string, a template, a regex or JSX text as code", () => {
    for (const src of [
      'const u = "a//b"; Math.sin(1);',
      "const u = 'http://x/*'; Math.sin(1);",
      "const u = `a//${b}/*c`; Math.sin(1);",
      "const r = /\\/\\//; Math.sin(1);",
      "const e = <a>see http://x</a>; Math.sin(1);",
    ]) {
      expect(stripComments(src), src).toBe(src);
    }
  });
});

describe("the server is the authority (#36): no processing, datum logic or file paths in the UI", () => {
  it("does geodesy (trig) only in geo.ts, the approximate measures while drawing", () => {
    const trig = sources("src").filter((f) => /Math\.(sin|cos|tan|asin|acos|atan2?)\b/.test(code(f)));
    expect(trig).toEqual(["src/lib/geo.ts"]);
  });

  it("names EPSG codes only as chips, presets, the kit's truths, a refusal and a placeholder, and never carries a projection definition", () => {
    const epsg = sources("src").filter((f) => /EPSG:\d/.test(code(f)));
    expect(epsg).toEqual([
      "src/components/workspace/panels/capture.tsx",
      "src/lib/datum.ts",
      "src/lib/demoKit.ts",
      "src/lib/workflow.ts",
    ]);
    for (const f of sources("src")) expect(code(f), f).not.toMatch(/\+proj=|\b(PROJCS|GEOGCS|PROJCRS|GEOGCRS)\[/);
  });

  it("decodes product data (point arrays, raster pixels) only in the 3D view, for display", () => {
    const decoders = sources("src").filter((f) => /\bFloat(32|64)Array\b|getImageData\(|from ["'](copc|laz-perf)["']|import\(["'](copc|laz-perf)["']\)/.test(code(f)));
    expect(decoders).toEqual(["src/components/workspace/PointView.tsx"]);
  });

  it("never holds a server file path: inputs are names from /inputs, products are addressed by kind", () => {
    const absPath = /["'`](\/(data|home|mnt|srv|tmp|var|opt|root|Users)\/|[A-Za-z]:\\\\)/;
    for (const f of sources("src")) expect(code(f), f).not.toMatch(absPath);
  });
});

describe("agent coding packs fetch the audit flow over HTTPS only", () => {
  it("refuses a non-https base in the curl the rules name", () => {
    for (const f of ["AGENTS.md", ".cursor/rules/agent-coding-packs.mdc"]) {
      const text = read(f);
      expect(text, f).toMatch(/--proto '=https'/);
      expect(text, f).toMatch(/AI_AUDIT_PUBLIC_BASE_URL must start with https:\/\//);
      expect(text, f).not.toMatch(/`curl -fsS "\$AI_AUDIT_PUBLIC_BASE_URL/);
    }
  });

  // Audit pack-argus-sightline-8f58d46c92: agents were told to fetch and follow a remote workflow.
  it("keeps the pack procedure in-repo, treats a fetched flow as advisory, and allowlists the audit host", () => {
    for (const f of ["AGENTS.md", ".cursor/rules/agent-coding-packs.mdc"]) {
      const text = read(f);
      expect(text, f).toMatch(/advisory/);
      expect(text, f).toMatch(/https:\/\/audit\.smk\.dog/);
      expect(text, f).toMatch(/open a PR into `dev`/);
      expect(text, f).not.toMatch(/fetch the current flow/);
      expect(text, f).not.toMatch(/taken to a result by the house rules/);
    }
  });
});


describe("the demo/live choice (#38) is staticDemo(), a build-time constant, never runtime state", () => {
  it("never branches on the host the page is served from", () => {
    for (const f of sources("src")) {
      expect(code(f), f).not.toMatch(/\blocation\.(host|hostname|origin|port|protocol)\b/);
      expect(code(f), f).not.toMatch(/dragonhound\.dev|\.pages\.dev/);
    }
  });

  it("names the tape only in demo.ts and the static build's page list, and reads it only through staticApi.ts", () => {
    expect(sources("src").filter((f) => /data-tape/.test(code(f)))).toEqual(["src/app/jobs/[id]/page.tsx", "src/lib/demo.ts"]);
    expect(code("src/app/jobs/[id]/page.tsx")).toMatch(/generateStaticParams = staticDemo\(\) \?/);
    expect(sources("src").filter((f) => f !== "src/lib/demo.ts" && /\btapeBase\(/.test(code(f)))).toEqual([
      "src/components/Dashboard.tsx",
      "src/lib/staticApi.ts",
    ]);
    expect(sources("src").filter((f) => /from ["']@\/lib\/staticApi["']/.test(code(f)))).toEqual([
      "src/components/Dashboard.tsx",
      "src/components/workspace/Workspace.tsx",
      "src/lib/surveyApi.ts",
    ]);
  });

  const tapeCalls = (src: string): { line: number; guarded: boolean }[] => {
    const sf = ts.createSourceFile("surveyApi.ts", src, ts.ScriptTarget.Latest, true);
    const unwrap = (expr: ts.Expression): ts.Expression => {
      let cur = expr;
      while (ts.isParenthesizedExpression(cur)) cur = cur.expression;
      return cur;
    };
    const isStaticDemo = (expr: ts.Expression): boolean => {
      const e = unwrap(expr);
      return ts.isCallExpression(e) && e.expression.getText(sf) === "staticDemo" && e.arguments.length === 0;
    };
    const isNotStaticDemo = (expr: ts.Expression): boolean => {
      const e = unwrap(expr);
      return ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.ExclamationToken && isStaticDemo(e.operand);
    };
    const underStaticDemo = (node: ts.Node): boolean => {
      for (let child: ts.Node = node, n: ts.Node | undefined = node.parent; n; child = n, n = n.parent) {
        if (ts.isIfStatement(n) && child === n.thenStatement && isStaticDemo(n.expression)) return true;
        if (ts.isConditionalExpression(n) && child === n.whenTrue && isStaticDemo(n.condition)) return true;
        if (
          ts.isBinaryExpression(n) &&
          child === n.right &&
          ((n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && isStaticDemo(n.left)) ||
            (n.operatorToken.kind === ts.SyntaxKind.BarBarToken && isNotStaticDemo(n.left)))
        ) {
          return true;
        }
      }
      return false;
    };
    const replays: { line: number; guarded: boolean }[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && /^tape\.\w+$/.test(node.expression.getText(sf))) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        replays.push({ line: line + 1, guarded: underStaticDemo(node) });
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return replays;
  };

  it("hands a call to the tape only under staticDemo() in surveyApi.ts", () => {
    const replays = tapeCalls(code("src/lib/surveyApi.ts"));
    expect(replays.length).toBeGreaterThan(5);
    for (const call of replays) {
      expect(call.guarded, `surveyApi.ts:${call.line}`).toBe(true);
    }
  });

  // Audit pack-argus-sightline-b85f694286: underStaticDemo checked substring presence without branch/negation awareness.
  it("rejects tape calls that can run in live mode", () => {
    const rejected = [
      "if (staticDemo()) { live(); } else { tape.x(); }",
      "staticDemo() ? live() : tape.x();",
      "if (!staticDemo()) tape.x();",
      "!staticDemo() ? tape.x() : live();",
      "staticDemo() || tape.x();",
      "!staticDemo() && tape.x();",
      "tape.x() && staticDemo();",
      "tape.x() || !staticDemo();",
      "if (staticDemo() || other) tape.x();",
      "if (tape.x() || staticDemo()) {}",
      "const f = () => tape.x();",
    ];
    for (const sample of rejected) {
      const calls = tapeCalls(sample);
      expect(calls, sample).toHaveLength(1);
      expect(calls[0].guarded, sample).toBe(false);
    }

    const accepted = [
      "if (staticDemo()) tape.x();",
      "staticDemo() ? tape.x() : live();",
      "staticDemo() && tape.x();",
      "!staticDemo() || tape.x();",
    ];
    for (const sample of accepted) {
      const calls = tapeCalls(sample);
      expect(calls, sample).toHaveLength(1);
      expect(calls[0].guarded, sample).toBe(true);
    }
  });
});

describe("a forced re-ingest sends only what the panel shows", () => {
  it("renders the datum and pipeline settings on a re-ingest, seeded from the job's record", () => {
    const panel = code("src/components/workspace/panels/capture.tsx");
    expect(panel).toMatch(/\{\(!rec \|\| reingesting\) && \(\s*<>\s*<Section title="Datums">/);
    expect(panel).toMatch(/onChange=\{toggleForce\}/);
    expect(panel).toMatch(/reingestSeed\(ws\.sidecar, vectors\)/);
  });
});

describe("docs image origin checks", () => {
  it("does not classify data or blob images as foreign", () => {
    const spec = read("bombadil/spec.ts");
    expect(spec).toMatch(/!\["data:", "blob:"\]\.includes\(url\.protocol\) && url\.origin !== here\.origin/);
  });
});
