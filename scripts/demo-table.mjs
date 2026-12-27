// The README's guided-demo table, from schema/demo-record.json. Shared by
// scripts/demo-record.mjs (which writes it) and src/lib/sync.test.ts (which
// fails `make check` when the README and the record disagree).

export const DEMO_START = "<!-- demo-record:start -->";
export const DEMO_END = "<!-- demo-record:end -->";

/** The table with its markers, indented to sit inside the README's list item. */
export function demoTable(record) {
  const n = (v) => v.toFixed(1);
  return [
    DEMO_START,
    "  | Demo check | Truth | Measured |",
    "  |---|---|---|",
    ...record.checks.map((c) => `  | ${c.label} | ${n(c.truth)} ${c.unit} | ${n(c.measured)} ${c.unit} |`),
    "",
    `  Measured by \`make demo-record\` against argus-survey ${record.survey.version} @ \`${record.survey.commit.slice(0, 7)}\`.`,
    `  ${DEMO_END}`,
  ].join("\n");
}

/**
 * `readme` with the text from DEMO_START to DEMO_END replaced by `table`. Throws unless each marker appears exactly
 * once, start before end: a second start marker would otherwise hide the README after it from the splice.
 */
export function spliceDemoTable(readme, table) {
  const count = (m) => readme.split(m).length - 1;
  const start = readme.indexOf(DEMO_START);
  const end = readme.indexOf(DEMO_END);
  if (count(DEMO_START) !== 1 || count(DEMO_END) !== 1 || end < start) {
    throw new Error(`README.md needs exactly one ${DEMO_START} … ${DEMO_END} pair, start first`);
  }
  return readme.slice(0, start) + table + readme.slice(end + DEMO_END.length);
}
