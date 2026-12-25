import { access, rename, rm } from "node:fs/promises";

/**
 * Put directory `staged` in place of `target`, whole: the old `target` is moved aside first and removed only once
 * `staged` is in, so a failure before or during the swap leaves the old one where it was. Both must be on the same
 * filesystem (rename).
 */
export async function replaceDir(staged, target) {
  await access(staged);
  const backup = `${target}.old`;
  await rm(backup, { recursive: true, force: true });
  let moved = false;
  try {
    await rename(target, backup);
    moved = true;
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  try {
    await rename(staged, target);
  } catch (e) {
    if (moved) await rename(backup, target);
    throw e;
  }
  await rm(backup, { recursive: true, force: true });
}
