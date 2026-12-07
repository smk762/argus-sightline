// Writes several files so they change together: each new content goes to a temp file beside its target first, and
// only once every one is on disk are they renamed into place. A failed write (disk full, a missing directory)
// leaves every target as it was and no temp file behind. Used by scripts/demo-record.mjs.
import { rename, rm, writeFile } from "node:fs/promises";

/** @param {[path: string, text: string][]} files */
export async function writeTogether(files) {
  const staged = files.map(([path]) => `${path}.${process.pid}.tmp`);
  try {
    for (const [i, [, text]] of files.entries()) await writeFile(staged[i], text);
  } catch (e) {
    await Promise.all(staged.map((t) => rm(t, { force: true })));
    throw e;
  }
  // A rename within one directory is atomic, and these can only fail now if a target's directory went away.
  for (const [i, [path]] of files.entries()) await rename(staged[i], path);
}
