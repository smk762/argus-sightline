/**
 * The GitHub configuration under .github/: every workflow loads, runs with a read-only token unless a job asks for
 * more, and runs other people's actions only at a commit SHA; Dependabot waits a while before proposing a release; a
 * release publishes only tested code, and argus-ci's suite and branch rules are called.
 *
 * No YAML parser is a dependency (ADR 0013), so the shape check reads lines. Outside a block scalar, every line is
 * blank, a comment, a `key:` entry or a `- ` item. That catches the mistake a hand merge makes, a key that lost its
 * colon. GitHub then can't load the file and runs none of its jobs. It is not a full YAML check.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");
const workflows = readdirSync(join(root, ".github", "workflows"))
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => `.github/workflows/${f}`);

const indent = (line: string): number => line.length - line.trimStart().length;
const KEY = /^(- +)*("[^"]*"|'[^']*'|[^\s#"'\-][^:#]*?|-[^\s:#][^:#]*?):(\s|$)/;
const BLOCK_SCALAR = /(:|^-)\s+[|>][+-]?\d*\s*(#.*)?$/;

/** Lines (1-based, with their text) that are neither blank, a comment, a mapping entry nor a sequence item. */
function strayLines(yaml: string): string[] {
  const stray: string[] = [];
  let block: number | null = null; // the indent of the line that opened a block scalar, while inside it
  yaml.split("\n").forEach((line, i) => {
    const text = line.trim();
    if (block !== null) {
      if (text === "" || indent(line) > block) return;
      block = null;
    }
    if (text === "" || text.startsWith("#") || text === "---") return;
    if (!KEY.test(text) && !/^-(\s|$)/.test(text)) stray.push(`${i + 1}: ${text}`);
    if (BLOCK_SCALAR.test(text.replace(/\s+#.*$/, ""))) {
      block = indent(line) + (/^(?:-\s+)+(?=[^\s|>])/.exec(line.trimStart())?.[0].length ?? 0);
    }
  });
  return stray;
}

/**
 * The lines of the block `key` opens in `yaml`, at the indent of `key`'s line: the value on its own line, then every
 * deeper line, comments and blank lines dropped. `null` when no line at that indent opens it.
 */
function block(yaml: string, key: string, at = 0): string[] | null {
  const lines = yaml.split("\n");
  const start = lines.findIndex((l) => indent(l) === at && l.trimStart().startsWith(`${key}:`));
  if (start < 0) return null;
  const head = lines[start].trimStart().slice(key.length + 1).replace(/\s+#.*$/, "").trim();
  const body: string[] = head ? [head] : [];
  for (const l of lines.slice(start + 1)) {
    const text = l.trim();
    if (text === "" || text.startsWith("#")) continue;
    if (indent(l) <= at) break;
    body.push(text.replace(/\s+#.*$/, ""));
  }
  return body;
}

/** Why a top-level `permissions:` block grants more than reading, or null: each scope is read or none, or none at all. */
function writeScopes(lines: string[] | null): string | null {
  if (lines === null) return "no top-level permissions";
  if (lines.length === 1 && /^(read-all|\{\s*\})$/.test(lines[0])) return null;
  const flow = lines.length === 1 && /^\{(.*)\}$/.exec(lines[0]);
  const scopes = flow ? flow[1].split(",").map((x) => x.trim()) : lines;
  const bad = scopes.filter((x) => !/^[\w-]+:\s*(read|none)$/.test(x));
  return bad.length ? `grants ${bad.join(", ")}` : null;
}

describe("block and writeScopes", () => {
  // Audit pack-argus-sightline-55d339511e: any top-level permissions block passed, write-all included.
  it("pass only a read-only top-level token", () => {
    const perms = (y: string) => writeScopes(block(y, "permissions"));
    expect(perms("permissions:\n  contents: read\n  actions: read # gate\n\njobs:\n  a:\n    permissions:\n      contents: write")).toBeNull();
    expect(perms("permissions: {}\njobs:")).toBeNull();
    expect(perms("permissions: read-all\n")).toBeNull();
    expect(perms("permissions: { contents: read, pages: none }\n")).toBeNull();
    expect(perms("permissions: write-all\n")).toMatch(/write-all/);
    expect(perms("permissions: { contents: write }\n")).toMatch(/contents: write/);
    expect(perms("permissions:\n  contents: read\n  packages: write\n")).toMatch(/packages: write/);
    expect(perms("jobs:\n  a:\n    permissions:\n      contents: read\n")).toMatch(/no top-level/);
  });

  // Audit pack-argus-sightline-55a090a20a: default-days counted only as the first key under cooldown.
  it("read a key anywhere in its block", () => {
    const yaml = "  - package-ecosystem: npm\n    cooldown:\n      semver-major-days: 30\n      default-days: 7\n    schedule:\n      interval: weekly";
    expect(block(yaml, "cooldown", 4)).toEqual(["semver-major-days: 30", "default-days: 7"]);
    expect(block("cooldown: {default-days: 3}", "cooldown")).toEqual(["{default-days: 3}"]);
    expect(cooldownDays(yaml)).toEqual([7]);
    expect(cooldownDays("  - package-ecosystem: npm\n    cooldown: { semver-major-days: 30, default-days: 3 }\n")).toEqual([3]);
    expect(cooldownDays("  - package-ecosystem: npm\n    cooldown:\n      semver-major-days: 30\n")).toEqual([null]);
    // Audit pack-argus-sightline-e32426e895: semver-*-days overrides default-days for its update type.
    expect(cooldownDays("  - package-ecosystem: npm\n    cooldown:\n      default-days: 7\n      semver-patch-days: 0\n")).toEqual([0]);
    expect(cooldownDays("  - package-ecosystem: npm\n    cooldown: { default-days: 7, semver-minor-days: 0 }\n")).toEqual([0]);
    expect(cooldownDays("  - package-ecosystem: npm\n    cooldown:\n      default-days: 7\n      semver-major-days: 2\n")).toEqual([2]);
    expect(cooldownDays("  - package-ecosystem: npm\n    cooldown:\n      default-days: 7\n      semver-patch-days: -1\n")).toEqual([null]);
  });
});

/**
 * Each Dependabot update's shortest cooldown wait in days (`default-days` and any `semver-*-days` override), in
 * order: null where an update sets no `default-days` or a non-integer `*-days` value.
 */
function cooldownDays(config: string): (number | null)[] {
  return config.split(/^(?=\s*- package-ecosystem:)/m).filter((u) => /^\s*- package-ecosystem:/.test(u)).map((u) => {
    const at = /^( *)cooldown:/m.exec(u);
    const lines = at ? block(u, "cooldown", at[1].length) ?? [] : [];
    const entries = [...lines.join(",").matchAll(/(?:^|[{,\s])([\w-]+-days):\s*([^\s,}]+)/g)];
    if (!entries.some(([, k]) => k === "default-days")) return null;
    const values = entries.map(([, , v]) => {
      const raw = v.replace(/^["']|["']$/g, "");
      return /^\d+$/.test(raw) ? Number(raw) : null;
    });
    if (values.some((v) => v === null)) return null;
    return Math.min(...(values as number[]));
  });
}

/** Each `uses:` step or job key in a workflow, with its ref and whatever follows it on the line. */
function usesRefs(text: string): { ref: string; rest: string }[] {
  return [...text.matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/gm)].map(([, ref, rest]) => ({ ref, rest }));
}

/** The lines outside a comment that hold a `uses:` key, however the YAML spaces it. */
function usesLines(text: string): number {
  return text.split("\n").filter((l) => /(?:^|[\s{,-])uses\s*:/.test(l.replace(/(^|\s)#.*$/, ""))).length;
}

describe("usesRefs", () => {
  // Audit pack-argus-sightline-021c6eebb5: only `- uses:` with one space was read, so `-   uses: x/y@v4` passed unchecked.
  it("reads a `uses:` however many spaces follow the dash, and counts every line that names one", () => {
    const text = ["    steps:", "      - uses: a/b@0 # v1", "      -   uses: c/d@v4", "      -\tuses: e/f@v4", "    uses: ./g.yml", "      # uses: not/a@step"].join("\n");
    expect(usesRefs(text).map((u) => u.ref)).toEqual(["a/b@0", "c/d@v4", "e/f@v4", "./g.yml"]);
    expect(usesLines(text)).toBe(4);
    expect(usesLines("      - { uses: h/i@v4 }")).toBe(1);
    expect(usesRefs("      - { uses: h/i@v4 }")).toHaveLength(0);
  });
});

describe("strayLines", () => {
  it("finds a key that lost its colon", () => {
    expect(strayLines("jobs:\n  a:\n    steps\n      - run: x\n")).toEqual(["3: steps"]);
  });

  it("catches sibling keys following a block scalar on a sequence item", () => {
    const yaml = [
      "jobs:",
      "  a:",
      "    steps:",
      "      - run: |",
      "          echo one",
      "        env",
      "          A: b",
    ].join("\n");
    expect(strayLines(yaml)).toEqual(["6: env"]);
  });

  it("passes entries, items, comments, flow values and block scalars", () => {
    const ok = [
      "on:",
      "  push:",
      '    tags: ["v*"]',
      "# a comment",
      "jobs:",
      "  a:",
      "    if: >-",
      "      github.event_name != 'x' ||",
      "      true",
      "    steps:",
      "      - uses: x/y@0 # v1",
      "      - run: |",
      "          echo one",
      "",
      "          BODY",
      "      - name: n",
      "        run: echo",
    ].join("\n");
    expect(strayLines(ok)).toEqual([]);
  });
});

describe(".github", () => {
  it("every workflow and dependabot.yml has a well-formed line structure", () => {
    for (const f of [...workflows, ".github/dependabot.yml"]) expect(strayLines(read(f)), f).toEqual([]);
  });

  it("every workflow sets a read-only top-level token scope, so no job runs with the repository default", () => {
    for (const f of workflows) expect(writeScopes(block(read(f), "permissions")), f).toBeNull();
  });

  it("every action or reusable workflow from another repo is pinned to a commit SHA, with its version beside it", () => {
    const uses = workflows.flatMap((f) => usesRefs(read(f)).map(({ ref, rest }) => ({ f, ref, rest })));
    expect(uses.length).toBeGreaterThan(0);
    // Every line that names a `uses:` key was read, so none can slip past in a spacing the pattern missed.
    for (const f of workflows) expect(usesRefs(read(f)), f).toHaveLength(usesLines(read(f)));
    for (const { f, ref, rest } of uses) {
      if (ref.startsWith("./")) continue;
      expect(ref, f).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
      expect(rest, `${f}: ${ref}`).toMatch(/^\s+# v\d+(\.\d+)*$/);
    }
  });

  it("Dependabot waits at least a day before proposing a newly published version", () => {
    const days = cooldownDays(read(".github/dependabot.yml"));
    expect(days.length).toBeGreaterThan(0);
    for (const d of days) expect(d).toBeGreaterThanOrEqual(1);
  });

  it("the Pages deploy queues by the ref it deploys and never cancels a release", () => {
    const pages = read(".github/workflows/pages.yml");
    const group = /^\s+group:\s*(.*)$/m.exec(pages)?.[1] ?? "";
    expect(group).toContain("github.event.workflow_run.head_branch");
    expect(pages).toMatch(/^\s+cancel-in-progress:\s*\$\{\{\s*!startsWith\(github\.ref, 'refs\/tags\/'\)\s*\}\}$/m);
  });

  // Audit pack-argus-sightline-eef573b160: a v* tag deployed to production after npm test alone, without CI's checks.
  it("the Pages deploy sends a release tag to production only once CI has passed on the tagged commit", () => {
    const pages = read(".github/workflows/pages.yml");
    expect(pages).toMatch(/^ {2}actions: read\b/m);
    const steps = pages.split(/\n(?= {6}- )/);
    const gate = steps.findIndex((s) => /startsWith\(github\.ref, 'refs\/tags\/'\)/.test(s) && /gh run list[^\n]*--workflow CI[^\n]*--commit "\$SHA"/.test(s));
    expect(gate).toBeGreaterThan(-1);
    expect(steps[gate]).toMatch(/\.conclusion == "success"/);
    // Audit pack-argus-sightline-46edab2e62: an empty run list (CI not started yet) ended the wait, so the release failed.
    expect(steps[gate]).toMatch(/jq -e 'length > 0 and all\(\.\[\]; \.status == "completed"\)'/);
    expect(steps[gate]).not.toMatch(/any\(\.\[\]; \.status != "completed"\)/);
    const deploy = steps.findIndex((s) => /step: deploy/.test(s));
    expect(gate).toBeLessThan(deploy);
  });

  // argus-sightline#120: a v* tag published the image and the Release with no test run behind it.
  it("a release publishes nothing unless a push run of CI passed on the tagged commit", () => {
    const release = read(".github/workflows/release.yml");
    const verify = block(release, "verify", 2) ?? [];
    expect(verify).toContain("actions: read");
    // The whole step, last in the job: anything that changes what passes shows here.
    const gate = verify.slice(verify.indexOf("- name: CI passed on the tagged commit"));
    expect(gate).toEqual([
      "- name: CI passed on the tagged commit",
      "env:",
      "GH_TOKEN: ${{ github.token }}",
      "SHA: ${{ github.sha }}",
      "run: |",
      "for _ in $(seq 90); do",
      'runs=$(gh run list --repo "$GITHUB_REPOSITORY" --workflow ci.yml --event push --commit "$SHA" --json status,conclusion)',
      `if jq -e 'any(.[]; .conclusion == "success")' <<<"$runs" >/dev/null; then exit 0; fi`,
      `if jq -e 'length > 0 and all(.[]; .status == "completed")' <<<"$runs" >/dev/null; then break; fi`,
      "sleep 10",
      "done",
      'echo "::error::CI has not passed on $SHA, so the release tag publishes nothing"',
      "exit 1",
    ]);
    expect(verify.filter((l) => /^(- )?(if|continue-on-error):/.test(l))).toEqual([]);
    // Every other job waits for it, and none has an `if:` that would run it after a failure.
    expect(block(release, "build-image", 2)).toContain("needs: verify");
    expect(block(release, "publish-image", 2)).toContain("needs: build-image");
    expect(block(release, "github-release", 2)).toContain("needs: publish-image");
    expect(release).not.toMatch(/^ {4}if:/m);
    const jobs = [...release.slice(release.indexOf("\njobs:")).matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);
    expect(jobs).toEqual(["verify", "build-image", "publish-image", "github-release"]);
  });

  // argus-sightline#120. The baseline is committed empty so the ratchet holds it there: with none on the base branch,
  // suite-rules takes a change's new baseline, violations and all, as first adoption.
  it("argus-ci's suite rules run against a committed baseline, and its branch rules run on every PR", () => {
    const call = (file: string, name: string) => block(read(`.github/workflows/${file}`), name, 2) ?? [];
    expect(call("suite.yml", "suite-rules")).toEqual([
      expect.stringMatching(/^uses: smk762\/argus-ci\/\.github\/workflows\/suite-rules\.yml@[0-9a-f]{40}$/),
    ]);
    expect(call("branch-rules.yml", "branch-rules")).toEqual([
      expect.stringMatching(/^uses: smk762\/argus-ci\/\.github\/workflows\/branch-rules\.yml@[0-9a-f]{40}$/),
    ]);
    // Audit pack-argus-sightline-7c83dce415: a branches filter skipped PRs whose base was neither dev nor main.
    expect(block(read(".github/workflows/branch-rules.yml"), "on")).toEqual([
      "pull_request:",
      "types: [opened, synchronize, reopened, edited]",
      "push:",
      "branches: [dev, main]",
    ]);
    expect(JSON.parse(read(".suite-rules-baseline.json")).entries).toEqual([]);
  });

  // Audit pack-argus-sightline-1ca051cf1c: a second push to dev cancelled the first commit's run, so it was never verified.
  it("CI cancels an older run only on a pull request", () => {
    const ci = block(read(".github/workflows/ci.yml"), "concurrency") ?? [];
    expect(ci).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
  });

  // argus-sightline#107: the job started out report-only, and a violation then left it green.
  it("a property violation in the hosted demo fails CI", () => {
    const job = block(read(".github/workflows/ci.yml"), "bombadil", 2) ?? [];
    expect(job).toContain("specification: bombadil/spec.ts");
    expect(job.filter((l) => /^["']?(if|continue-on-error|exit-on-violation)["']?\s*:/.test(l))).toEqual([]);
  });

  // Audit pack-argus-sightline-3b44d6eb69: the dh-shared check ran vendor/dh/sync-shared.mjs, which a change can edit.
  it("the dh-shared check runs the published checker, not the copy under review", () => {
    const job = (block(read(".github/workflows/ci.yml"), "dh-shared", 2) ?? []).join("\n");
    expect(job).toMatch(/curl -fsSL --proto '=https' https:\/\/dragonhound\.dev\/brand\/v1\/sync-shared\.mjs -o "\$RUNNER_TEMP\/sync-shared\.mjs"/);
    expect(job).toMatch(/sha256sum -c -/);
    expect(job).toMatch(/97332d1cc1936ddbeff665a2799a8aff29827c3ef49873cdd2203a72abe1a1c5/);
    expect(job).toMatch(/node "\$RUNNER_TEMP\/sync-shared\.mjs" --check \. --against https:\/\/dragonhound\.dev\/brand\/v1\/manifest\.json/);
    expect(job).not.toMatch(/node vendor\/dh\//);
  });

  // Audit pack-argus-sightline-befeea5073: a manual run deployed any branch it was started on.
  // Audit pack-argus-sightline-e8c64cebca: parse top-level boolean clauses so a dispatch can't slip past.
  it("a manual Pages deploy runs only on dev or a release tag", () => {
    const cond = (block(read(".github/workflows/pages.yml"), "if", 4) ?? []).join(" ");
    expect(manualDeployGuardProblems(cond)).toBeNull();
  });
});

/** Split `expr` on `op` at parenthesis depth 0 (outside single-quoted strings); null if parens are unbalanced. */
function splitTopLevel(expr: string, op: "||" | "&&"): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let inQuote = false;
  let start = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (inQuote) {
      if (ch === "'") {
        if (expr[i + 1] === "'") i++;
        else inQuote = false;
      }
      continue;
    }
    if (ch === "'") {
      inQuote = true;
    } else if (ch === "(") {
      depth++;
    } else if (ch === ")") {
      depth--;
      if (depth < 0) return null;
    } else if (depth === 0 && expr.startsWith(op, i)) {
      parts.push(expr.slice(start, i).trim());
      i += op.length - 1;
      start = i + 1;
    }
  }
  if (depth !== 0 || inQuote) return null;
  parts.push(expr.slice(start).trim());
  return parts;
}

/** Strip matching outer parentheses around the entire `expr`; null if parens are unbalanced. */
function unwrapParens(expr: string): string | null {
  let s = expr.trim();
  while (s.startsWith("(") && s.endsWith(")")) {
    let depth = 0;
    let inQuote = false;
    let wrapsAll = true;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inQuote) {
        if (ch === "'") {
          if (s[i + 1] === "'") i++;
          else inQuote = false;
        }
        continue;
      }
      if (ch === "'") inQuote = true;
      else if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth < 0) return null;
        if (depth === 0 && i < s.length - 1) {
          wrapsAll = false;
          break;
        }
      }
    }
    if (depth !== 0 || inQuote) return null;
    if (!wrapsAll) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

/** Recursively flatten top-level `||` clauses (including inside parenthesised groups); null if unbalanced. */
function topLevelDisjuncts(expr: string): string[] | null {
  const inner = unwrapParens(expr);
  if (inner === null) return null;
  const parts = splitTopLevel(inner, "||");
  if (parts === null) return null;
  if (parts.length === 1) return parts;
  const out: string[] = [];
  for (const part of parts) {
    const sub = topLevelDisjuncts(part);
    if (sub === null) return null;
    out.push(...sub);
  }
  return out;
}

/** Why a Pages `if:` condition could let an unrestricted `workflow_dispatch` through, or null when safe. */
function manualDeployGuardProblems(cond: string): string | null {
  const normalized = cond.replace(/^[|>][+-]?\s*/, "").replace(/\s+/g, " ").trim();
  const disjuncts = topLevelDisjuncts(normalized);
  if (!disjuncts || disjuncts.length === 0 || disjuncts.some((d) => !d)) return `unparseable condition: ${normalized}`;
  let hasDispatch = false;
  for (const d of disjuncts) {
    const inner = unwrapParens(d);
    if (inner === null) return `unbalanced parens in clause: ${d}`;
    const rawConjuncts = splitTopLevel(inner, "&&");
    if (!rawConjuncts || rawConjuncts.length === 0 || rawConjuncts.some((c) => !c)) return `unparseable clause: ${d}`;
    const conjuncts = rawConjuncts.map(unwrapParens);
    if (conjuncts.some((c) => c === null)) return `unbalanced parens in clause: ${d}`;
    if (conjuncts.includes("github.event_name == 'workflow_dispatch'")) {
      if (!conjuncts.includes("github.ref == 'refs/heads/dev' || startsWith(github.ref, 'refs/tags/v')")) {
        return `unrestricted workflow_dispatch clause: ${d}`;
      }
      hasDispatch = true;
    } else if (
      !conjuncts.includes("github.event_name == 'push'") &&
      !conjuncts.includes("github.event_name == 'workflow_run'")
    ) {
      return `clause does not require push or workflow_run: ${d}`;
    }
  }
  return hasDispatch ? null : "missing restricted workflow_dispatch clause";
}

describe("manualDeployGuardProblems", () => {
  // Audit pack-argus-sightline-e8c64cebca: unanchored substring match passed clauses that admit workflow_dispatch.
  it("accepts only clauses restricted to dev/release dispatch, push, or workflow_run", () => {
    const valid =
      ">- (github.event_name == 'workflow_dispatch' && (github.ref == 'refs/heads/dev' || startsWith(github.ref, 'refs/tags/v'))) || " +
      "github.event_name == 'push' || " +
      "(github.event_name == 'workflow_run' && (github.event.workflow_run.conclusion == 'success' || false))";
    expect(manualDeployGuardProblems(valid)).toBeNull();
    const bad = [
      "(github.event_name == 'workflow_dispatch' && (github.ref == 'refs/heads/dev' || startsWith(github.ref, 'refs/tags/v'))) || (github.event_name == 'push' || github.ref != '')",
      "(github.event_name == 'workflow_dispatch' && (github.ref == 'refs/heads/dev' || startsWith(github.ref, 'refs/tags/v'))) || !(github.event_name == 'push')",
      "(github.event_name == 'workflow_dispatch' && (github.ref == 'refs/heads/dev' || startsWith(github.ref, 'refs/tags/v'))) || ((github.event_name == 'push' || true) && github.ref != '')",
      "github.event_name == 'workflow_dispatch' || github.event_name == 'push'",
      "(github.event_name == 'workflow_dispatch' && (github.ref == 'refs/heads/dev' || startsWith(github.ref, 'refs/tags/v'))",
    ];
    for (const cond of bad) expect(manualDeployGuardProblems(cond), cond).not.toBeNull();
  });
});
