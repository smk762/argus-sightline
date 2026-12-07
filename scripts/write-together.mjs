// Writes several files so they change together: each new content goes to a temp file beside its target first, and
// only once every one is on disk are they renamed into place. A failed write (disk full, a missing directory)
// leaves every target as it was and no temp file behind. A failed rename (a target that is now a directory, a
// directory gone) can leave the set partly applied, so it removes the temp files not yet renamed and rethrows.
// Used by scripts/demo-record.mjs.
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
  // A rename within one directory is atomic; one that fails leaves the earlier targets replaced.
  let renamed = 0;
  try {
    for (const [i, [path]] of files.entries()) {
      await rename(staged[i], path);
      renamed = i + 1;
    }
  } catch (e) {
    await Promise.all(staged.slice(renamed).map((t) => rm(t, { force: true })));
    throw e;
  }
}
