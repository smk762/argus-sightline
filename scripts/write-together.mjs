// Writes several files so they change together: each new content goes to a temp file beside its target first, and
// only once every one is on disk are they renamed into place. Before the renames each existing target is hard-linked
// to a backup, so a failed rename puts back the targets already replaced and removes the ones it created. A failed
// write or link (disk full, a missing directory, a target that is a directory) changes no target. Either way no temp
// file is left behind, and a backup is removed only once its original is back in place. A rollback that itself fails
// (a directory removed mid-way) keeps that target's backup and names it in the error, so the original can be put back
// by hand. Temp names are random and created exclusively (`wx`), so a file or symlink planted at a guessable name is
// never written through.
//
// Like writeFile, a target that is a symlink keeps being one: the file it points to gets the new content. A target
// that exists keeps its mode bits. (Its owner and inode change, as with any rename.) Used by scripts/demo-record.mjs.
import { randomBytes } from "node:crypto";
import { chmod, link, realpath, rename, rm, stat, writeFile } from "node:fs/promises";

/** @param {unknown} e */
const missing = (e) => /** @type {NodeJS.ErrnoException} */ (e).code === "ENOENT";

/** `path` with any symlinks resolved, or `path` itself when there is nothing there yet. @param {string} path */
async function target(path) {
  try {
    return await realpath(path);
  } catch (e) {
    if (missing(e)) return path;
    throw e;
  }
}

/** @param {[path: string, text: string][]} files */
export async function writeTogether(files) {
  const paths = await Promise.all(files.map(([path]) => target(path)));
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
        await chmod(staged[i], (await stat(p)).mode & 0o7777);
        await link(p, backup[i]);
        existed[i] = true;
      } catch (e) {
        if (!missing(e)) throw e;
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
    const undone = await Promise.allSettled(
      paths.slice(0, renamed).map((p, i) => (existed[i] ? rename(backup[i], p) : rm(p, { force: true }))),
    );
    // A backup whose restore failed is the only copy of its original left: keep it.
    const kept = undone.flatMap((r, i) => (r.status === "rejected" && existed[i] ? [backup[i]] : []));
    await cleanUp([...staged, ...backup.filter((b) => !kept.includes(b))]);
    if (kept.length === 0) throw e;
    const why = e instanceof Error ? e.message : String(e);
    throw new Error(`writeTogether: ${why}, and the rollback failed: the originals are kept at ${kept.join(", ")}`, {
      cause: e,
    });
  }
  await cleanUp(backup);
}
