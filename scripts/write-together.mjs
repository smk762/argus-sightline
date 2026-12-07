// Writes several files so they change together: each new content goes to a temp file beside its target first, and
// only once every one is on disk are they renamed into place. Before the renames each existing target is hard-linked
// to a backup, so a failed rename puts back the targets already replaced and removes the ones it created. A failed
// write or link (disk full, a missing directory, a target that is a directory) changes no target. Either way no temp
// or backup file is left behind. The one gap is a rollback that itself fails (a directory removed mid-way): the
// original error is still thrown. Temp names are random and created exclusively (`wx`), so a file or symlink planted
// at a guessable name is never written through. Used by scripts/demo-record.mjs.
import { randomBytes } from "node:crypto";
import { link, rename, rm, writeFile } from "node:fs/promises";

/** @param {[path: string, text: string][]} files */
export async function writeTogether(files) {
  const paths = files.map(([path]) => path);
  const twice = paths.find((p, i) => paths.indexOf(p) !== i);
  if (twice !== undefined) throw new Error(`writeTogether: ${twice} is named more than once`);

  const tag = randomBytes(8).toString("hex");
  const staged = paths.map((p) => `${p}.${tag}.tmp`);
  const backup = paths.map((p) => `${p}.${tag}.bak`);
  /** @param {string[]} names */
  const cleanUp = (names) => Promise.all(names.map((n) => rm(n, { force: true })));

  /** Which targets existed, and so have a backup. */
  const existed = paths.map(() => false);
  try {
    for (const [i, [, text]] of files.entries()) await writeFile(staged[i], text, { flag: "wx" });
    for (const [i, p] of paths.entries()) {
      try {
        await link(p, backup[i]);
        existed[i] = true;
      } catch (e) {
        if (/** @type {NodeJS.ErrnoException} */ (e).code !== "ENOENT") throw e;
      }
    }
  } catch (e) {
    await cleanUp([...staged, ...backup]);
    throw e;
  }

  let renamed = 0;
  try {
    for (const [i, p] of paths.entries()) {
      await rename(staged[i], p);
      renamed = i + 1;
    }
  } catch (e) {
    await Promise.allSettled(
      paths.slice(0, renamed).map((p, i) => (existed[i] ? rename(backup[i], p) : rm(p, { force: true }))),
    );
    await cleanUp([...staged, ...backup]);
    throw e;
  }
  await cleanUp(backup);
}
