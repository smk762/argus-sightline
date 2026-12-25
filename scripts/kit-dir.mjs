// Finds the demo kit among the API's /inputs point files: the directory holding both site-e1.laz and site-e2.laz,
// matched by whole file name, so `old-site-e1.laz` is not the kit. Used by scripts/demo-record.mjs.

/**
 * @param {string[]} points the `points` names /inputs lists
 * @returns {string | null} the kit's directory as a name prefix ("" or ending in "/"), or null when there is none
 */
export function kitDir(points) {
  for (const p of points) {
    if (p !== "site-e1.laz" && !p.endsWith("/site-e1.laz")) continue;
    const dir = p.slice(0, -"site-e1.laz".length);
    if (points.includes(`${dir}site-e2.laz`)) return dir;
  }
  return null;
}
