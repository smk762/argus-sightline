// The hosted demo's tape only ever holds public data, never a client's survey. Every input the recording
// names (the API's /inputs listing, each step's request, the sidecar's inputs and command lines) must be a
// file of a dataset on the allowlist below, fetched from that dataset's public source or drawn in this repo.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTape } from "@/lib/tape";

const root = new URL("../../", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, root), "utf8");
const readJson = (rel: string) => JSON.parse(read(rel));

/**
 * Public datasets the tape may carry, by their directory under the survey data root. `fetched` names each
 * file taken from the dataset's public source (and the source it must come from); `drawn` names the
 * vectors written for the demo, which live in scripts/tape-data/, and the feature names each may carry. Adding a dataset here is a privacy
 * decision: it needs a public source, a licence that allows redistribution and a PROVENANCE.md entry.
 */
const PUBLIC_DATASETS: Record<string, { fetched: Record<string, RegExp>; drawn: Record<string, string[]>; licence: string }> = {
  "usgs-3dep": {
    // USGS 3DEP lidar on AWS Open Data (Entwine Point Tiles). Public domain.
    fetched: { "site.laz": /^https:\/\/s3-us-west-2\.amazonaws\.com\/usgs-lidar-public\/[A-Za-z0-9_]+\/ept\.json$/ },
    drawn: { "pile.geojson": ["twin piles"], "xs1.geojson": ["xs1"] },
    licence: "public domain",
  },
};

const tape = parseTape(readJson("public/data-tape/tape.json"));
const job = readJson(`public/data-tape/jobs/${tape.job}/job.json`);
const makefile = read("Makefile");
const provenance = read(`public/data-tape/${tape.provenance ?? "PROVENANCE.md"}`);
const makeVar = (name: string) =>
  makefile.split("\n").find((l) => l.startsWith(`${name} = `))?.slice(name.length + 3).trim() ?? "";

/** Whether `rel` (`<dataset>/<file>`) is a file of an allowlisted public dataset. */
function isPublic(rel: string): boolean {
  const [dir, file, ...rest] = rel.split("/");
  // Own keys only: `in` or plain indexing would let "usgs-3dep/constructor" through on Object.prototype.
  if (rest.length !== 0 || !Object.hasOwn(PUBLIC_DATASETS, dir)) return false;
  const ds = PUBLIC_DATASETS[dir];
  return Object.hasOwn(ds.fetched, file) || Object.hasOwn(ds.drawn, file);
}

/** Every `/data/in/…` path anywhere inside `value`'s strings, including those inside a command line. */
function dataInPaths(value: unknown): string[] {
  return strings(value).flatMap((s) => s.match(/\/data\/in\/[^\s"'=,;]+/g) ?? []);
}

/**
 * A file extension: a dot, then a letter and any number of letters or digits (`.laz`, `.png`, `.geopackage`). A token
 * ending in one names a file, wherever it sits. Any extension counts, not a list of known ones, so a format nobody
 * thought of still fails closed; `0.5` doesn't count, as its "extension" starts with a digit.
 */
const FILE_EXT = /\.[a-z][a-z0-9]*$/i;

/** PDAL stage names (`readers.las`): file-like, but they name a stage, not a file. */
const PDAL_STAGE = /^(?:readers|writers|filters)\.\w+$/;

/** GDAL's virtual names that hold no file: standard in and out, and its in-memory files. */
const GDAL_STREAM = /^\/vsi(?:stdout|stdin)\/$|^\/vsimem\/[^/]/;

/** PROJ grids a command may name bare (`+grids=…`): PROJ finds them in its own data directory, not the working one. */
const PROJ_GRIDS = ["us_noaa_g2018u0.tif"];

/** Density units in the sidecar (`pts/m²`): a slash, but not a path. */
const UNIT = /^pts\/m[²2]$/;

/** The words of every string in `value`, split where a command line or a `--flag=value` would split them. */
function tokens(value: unknown): string[] {
  return strings(value).flatMap((s) => s.split(/[\s"'=,;()]+/)).filter(Boolean);
}

/**
 * The file references in `value` (a sidecar) that aren't where job `job` may read or write: a `/data/in/` file
 * outside the allowlist, any other absolute path but the job's own directory, survey's temp files or GDAL's
 * stdout, stdin and in-memory names (any other `/vsi` wrapper, such as `/vsizip/` or `/vsicurl/`, names a file or a
 * URL inside it, so it is a stray), any path with a `..` segment, and any relative path to a file (`in/client/a.laz`, `./a.laz`, or a
 * bare `a.laz` in a command line, but for a PDAL stage or a PROJ grid), which could reach the data root from a
 * working directory this can't see. A bare name outside `commands` (a product's `path`) is the job's own file.
 * Fails closed: an unrecognised path is a stray, not a pass.
 */
function strayPaths(value: unknown, job: string): string[] {
  const inCommands = new Set(tokens((value as { commands?: unknown } | null)?.commands));
  return tokens(value).filter((t) => {
    if (t.split("/").includes("..")) return true;
    if (t.startsWith("/data/in/")) return !isPublic(t.slice("/data/in/".length));
    if (t.startsWith("/")) return !(t === "/" || t === `/data/jobs/${job}` || t.startsWith(`/data/jobs/${job}/`) || t.startsWith("/tmp/argus-survey-") || GDAL_STREAM.test(t));
    if (t.includes("/") && !t.startsWith("/")) {
      if (UNIT.test(t)) return false;
      // A relative path: `./…`, a glob, an extension, or a segment of two or more characters (`in/client`). A one-letter
      // math fragment such as `R/` from `R/(R+h)` is not a path.
      if (t.startsWith("./") || t.startsWith("../") || t.includes("*") || FILE_EXT.test(t)) return true;
      return t.split("/").some((s) => s.length >= 2);
    }
    return inCommands.has(t) && FILE_EXT.test(t) && !PDAL_STAGE.test(t) && !PROJ_GRIDS.includes(t);
  });
}

const FILE_KEY = /^(inputs?|files?|path|polygon|boundary|design|check|points)$/i;

/** Values under an inputs/file-style key, however deep: a request names its files there, extension or not. */
function namedRequestFiles(value: unknown, key = ""): string[] {
  if (typeof value === "string") return FILE_KEY.test(key) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap((v) => namedRequestFiles(v, key));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => namedRequestFiles(v, k));
  return [];
}

/** The file references in a step's request (input names, or `/data/in/` paths) that aren't allowlisted. */
function strayRequestFiles(body: unknown): string[] {
  const named = namedRequestFiles(body).filter(
    (t) => !isPublic(t.startsWith("/data/in/") ? t.slice("/data/in/".length) : t),
  );
  const fromTokens = tokens(body).filter(
    (t) => (t.includes("/") || FILE_EXT.test(t)) && !isPublic(t.startsWith("/data/in/") ? t.slice("/data/in/".length) : t),
  );
  return [...new Set([...named, ...fromTokens])];
}

/**
 * `s` with the placeholders the API writes for its data and jobs roots (argus-survey 0.4.0 on) turned back into the
 * image's directories, so a path is checked the same way under either spelling.
 */
const expandRoots = (s: string): string => s.replaceAll("$SURVEY_DATA_DIR", "/data/in").replaceAll("$SURVEY_JOBS_DIR", "/data/jobs");

/** Every string in `value`, however deep, with survey's root placeholders expanded. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [expandRoots(value)];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

/** Every position of a GeoJSON geometry, by its type; a type the drawn vectors don't use is refused, not skipped. */
function positions(geometry: { type: string; coordinates: unknown }): number[][] {
  const c = geometry.coordinates;
  switch (geometry.type) {
    case "Point":
      return [c as number[]];
    case "LineString":
    case "MultiPoint":
      return c as number[][];
    case "Polygon":
    case "MultiLineString":
      return (c as number[][][]).flat();
    case "MultiPolygon":
      return (c as number[][][][]).flat(2);
    default:
      throw new Error(`a drawn vector has a ${geometry.type} geometry, which this check doesn't read`);
  }
}

/**
 * What a drawn vector carries beyond its shapes and its reviewed names: any other member of the collection, a
 * feature or a geometry, any other property, and any name not in `names`.
 */
function drawnExtras(fc: Record<string, unknown>, names: string[]): string[] {
  const extra = (o: object, allowed: string[], where: string) =>
    Object.keys(o).filter((k) => !allowed.includes(k)).map((k) => `${where}.${k}`);
  const features = (fc.features ?? []) as Record<string, Record<string, unknown>>[];
  return [
    ...extra(fc, ["type", "features"], "collection"),
    ...features.flatMap((f, i) => [
      ...extra(f, ["type", "geometry", "properties"], `features[${i}]`),
      ...extra(f.geometry ?? {}, ["type", "coordinates"], `features[${i}].geometry`),
      ...extra(f.properties ?? {}, ["name"], `features[${i}].properties`),
      ...(f.properties && "name" in f.properties && !names.includes(f.properties.name as string)
        ? [`features[${i}].properties.name=${JSON.stringify(f.properties.name)}`]
        : []),
    ]),
  ];
}

/** Web Mercator (EPSG:3857) to lon/lat. */
const R = 6378137;
const toLonLat = ([x, y]: number[]) => [(x / R) * (180 / Math.PI), Math.atan(Math.sinh(y / R)) * (180 / Math.PI)];

describe("the provenance checks themselves", () => {
  it("allowlist only a dataset's own files, never an Object.prototype key", () => {
    expect(isPublic("usgs-3dep/site.laz")).toBe(true);
    for (const rel of ["usgs-3dep/constructor", "usgs-3dep/toString", "usgs-3dep/__proto__", "constructor/name", "__proto__/site.laz"]) {
      expect(isPublic(rel), rel).toBe(false);
    }
  });

  // Audit packs pack-argus-sightline-432b113fc9 and pack-argus-sightline-a065fccaca: a request naming a bare file,
  // or a command line reaching the data root by a relative path, passed.
  it("count any file a request names, with or without a slash", () => {
    expect(strayRequestFiles({ inputs: ["usgs-3dep/site.laz"], polygon: "usgs-3dep/pile.geojson", t_srs: "EPSG:6340+5703" })).toEqual([]);
    expect(strayRequestFiles({ file: "client_site.laz", inputs: ["client/a.laz"], cmd: "x /data/in/client/b.laz" })).toEqual([
      "client_site.laz",
      "client/a.laz",
      "/data/in/client/b.laz",
    ]);
    // Audit pack-argus-sightline-37b3f1bd90: a bare name with no extension under `inputs` passed.
    expect(strayRequestFiles({ inputs: ["client_site"] })).toEqual(["client_site"]);
  });

  it("fail a sidecar path outside the job, temp and public input locations, or relative to an unseen directory", () => {
    const ok = {
      commands: ["pdal translate /data/in/usgs-3dep/site.laz /data/jobs/j/points.copc.laz readers.las", "gdal_translate /vsistdout/ /tmp/argus-survey-x/c.tif /data/jobs/j/dtm.tif", "cs2cs +grids=us_noaa_g2018u0.tif"],
      products: { dtm: { path: "dtm.tif" } },
      unit: "pts/m²",
    };
    expect(strayPaths(ok, "j")).toEqual([]);
    const bad = ["cd /data && pdal translate in/client/a.laz /data/jobs/j/out.laz", "pdal translate ./in/client/a.laz /data/jobs/j/o.laz", "x data/in/c/d.tif", "cd /data/in/client", "y /home/me/site.laz", "z /data/jobs/other/a.tif"];
    expect(strayPaths({ commands: bad }, "j")).toEqual(["/data", "in/client/a.laz", "./in/client/a.laz", "data/in/c/d.tif", "/data/in/client", "/home/me/site.laz", "/data/jobs/other/a.tif"]);
    // Audit pack-argus-sightline-caece90155: a relative directory or glob with no extension passed.
    expect(strayPaths({ commands: ["cd in/client", "x in/client/", "y in/client/*"] }, "j")).toEqual(["in/client", "in/client/", "in/client/*"]);
  });

  // Audit pack-argus-sightline-d4b8ba6dfe: a bare file name in a command line resolves against a working directory
  // this can't see, and passed.
  it("fail a bare file name in a command line, but not a PDAL stage, a PROJ grid or a product's own name", () => {
    expect(strayPaths({ commands: ["pdal translate client_site.laz /data/jobs/j/out.laz"] }, "j")).toEqual(["client_site.laz"]);
    expect(strayPaths({ commands: [{ pipeline: [{ type: "readers.las" }] }, "x +grids=us_noaa_g2018u0.tif"], products: { a: { path: "a.tif" } } }, "j")).toEqual([]);
  });

  // Audit pack-argus-sightline-9de97800f0: only listed extensions counted, so `client_site.png` or `acme.gpx` passed.
  it("count a file of any extension, but not a number", () => {
    expect(strayRequestFiles({ file: "client_site.png", boundary: "acme.gpx", plan: "site.dwg", db: "survey.mbtiles", resolution: "0.5" })).toEqual([
      "client_site.png",
      "acme.gpx",
      "site.dwg",
      "survey.mbtiles",
    ]);
    // Audit pack-argus-sightline-06cedbaf29: an extension longer than 8 characters was not a file.
    expect(strayRequestFiles({ file: "acme.geopackage" })).toEqual(["acme.geopackage"]);
    expect(strayPaths({ commands: ["x client_site.png 0.5 /data/jobs/j/a.tif", "y in/acme.gpx"] }, "j")).toEqual(["client_site.png", "in/acme.gpx"]);
  });

  // Audit pack-argus-sightline-3fe4aa8d15: any `/vsi` prefix passed, so a GDAL wrapper around a client file or a URL did.
  it("pass GDAL's stdout, stdin and in-memory names, but not a /vsi wrapper around a file or a URL", () => {
    expect(strayPaths({ commands: ["x /vsistdout/ /vsistdin/ /vsimem/a.tif /data/jobs/j/a.tif"] }, "j")).toEqual([]);
    const wrapped = ["/vsizip//data/in/client/a.zip/x.tif", "/vsicurl/https://example.com/a.tif", "/vsis3/bucket/a.tif", "/vsigzip//home/me/a.gz", "/vsimem/", "/vsistdout/x"];
    expect(strayPaths({ commands: wrapped.map((p) => `x ${p}`) }, "j")).toEqual(wrapped);
  });

  // Audit pack-argus-sightline-e020a9ad05: an allowed prefix followed by `..` climbed out of it and passed.
  it("fail a path that climbs out of an allowed directory", () => {
    const climbs = ["/tmp/argus-survey-x/../../../home/me/site.laz", "/data/jobs/j/../../../client/a.laz", "/vsi/../home/me/a.laz"];
    expect(strayPaths({ commands: climbs.map((p) => `x ${p}`) }, "j")).toEqual(climbs);
  });

  // Audit pack-argus-sightline-525fe5f53f: anything but a Polygon or LineString threw, or was checked as nonsense.
  it("read every position of each geometry type, and refuse one it doesn't know", () => {
    expect(positions({ type: "Point", coordinates: [1, 2] })).toEqual([[1, 2]]);
    expect(positions({ type: "LineString", coordinates: [[1, 2], [3, 4]] })).toEqual([[1, 2], [3, 4]]);
    expect(positions({ type: "Polygon", coordinates: [[[1, 2], [3, 4], [1, 2]]] })).toEqual([[1, 2], [3, 4], [1, 2]]);
    expect(positions({ type: "MultiPolygon", coordinates: [[[[1, 2], [3, 4], [1, 2]]], [[[5, 6], [7, 8], [5, 6]]]] })).toHaveLength(6);
    expect(() => positions({ type: "GeometryCollection", coordinates: [] })).toThrow(/GeometryCollection/);
  });

  // Audit pack-argus-sightline-9c40562ae9: only property keys were checked, so a client's name could ride in a
  // property value or a member outside the features.
  it("find anything a drawn vector carries beyond its shapes and reviewed names", () => {
    const feature = { type: "Feature", properties: { name: "xs1" }, geometry: { type: "LineString", coordinates: [] } };
    expect(drawnExtras({ type: "FeatureCollection", features: [feature] }, ["xs1"])).toEqual([]);
    const leaky = { type: "FeatureCollection", name: "Acme quarry", crs: {}, features: [{ ...feature, id: "acme-1", properties: { name: "Acme pile" } }] };
    expect(drawnExtras(leaky, ["xs1"])).toEqual(["collection.name", "collection.crs", "features[0].id", 'features[0].properties.name="Acme pile"']);
  });

  // argus-survey 0.4.0 on names its roots by placeholder over the API: without expanding them, no path was checked as an input.
  it("read survey's root placeholders as the directories they stand for", () => {
    const ok = { inputs: [{ path: "$SURVEY_DATA_DIR/usgs-3dep/site.laz" }], commands: ["pdal translate $SURVEY_DATA_DIR/usgs-3dep/site.laz $SURVEY_JOBS_DIR/j/a.laz"] };
    expect(strayPaths(ok, "j")).toEqual([]);
    expect(dataInPaths(ok)).toHaveLength(2);
    const bad = ["x $SURVEY_DATA_DIR/client/a.laz", "--filename=$SURVEY_JOBS_DIR/other/a.tif", "y $SURVEY_DATA_DIR/../home/a.laz", "z $SURVEY_DATA_DIR"];
    expect(strayPaths({ commands: bad }, "j")).toEqual(["/data/in/client/a.laz", "/data/jobs/other/a.tif", "/data/in/../home/a.laz", "/data/in"]);
    expect(strayRequestFiles({ inputs: ["$SURVEY_DATA_DIR/client/a.laz"] })).not.toEqual([]);
  });

  it("find input paths inside command lines and joined flags, not only whole strings", () => {
    const sidecar = { commands: ["pdal translate /data/in/client/a.laz out.laz", "--filename=/data/in/client/b.laz", "x '/data/in/c/d.tif'"] };
    expect(dataInPaths(sidecar)).toEqual(["/data/in/client/a.laz", "/data/in/client/b.laz", "/data/in/c/d.tif"]);
  });
});

describe("the tape's provenance", () => {
  it("names its provenance file, which credits each dataset's source and licence", () => {
    expect(tape.provenance).toBe("PROVENANCE.md");
    for (const ds of Object.values(PUBLIC_DATASETS)) expect(provenance.toLowerCase()).toContain(ds.licence);
    expect(provenance).toContain(makeVar("TAPE_EPT"));
  });

  it("records one job, named for an allowlisted public dataset", () => {
    expect(Object.keys(PUBLIC_DATASETS)).toContain(tape.job);
    expect(readdirSync(new URL("public/data-tape/jobs/", root))).toEqual([tape.job]);
    expect(readJson("public/data-tape/jobs.json").jobs.map((j: { job_id: string }) => j.job_id)).toEqual([tape.job]);
    expect(tape.runs.every((r) => r.job === tape.job)).toBe(true);
  });

  it("lists only public inputs under the data root", () => {
    const inputs = readJson("public/data-tape/inputs.json") as Record<string, string[]>;
    for (const rel of Object.values(inputs).flat()) expect(isPublic(rel), rel).toBe(true);
  });

  it("sent only public inputs in each step's request", () => {
    for (const run of tape.runs) {
      expect(strayRequestFiles(run.body), run.step).toEqual([]);
    }
  });

  it("read only public inputs, as the sidecar and its command lines show", () => {
    const paths = [...job.inputs.map((i: { path: string }) => expandRoots(i.path)), ...dataInPaths(job)];
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(path.startsWith("/data/in/"), path).toBe(true);
      expect(isPublic(path.slice("/data/in/".length)), path).toBe(true);
    }
    expect(strayPaths(job, tape.job)).toEqual([]);
  });

  it("fetched the point cloud from the dataset's public source, at the tile the Makefile names", () => {
    const ds = PUBLIC_DATASETS[tape.job];
    expect(makeVar("TAPE_EPT")).toMatch(ds.fetched["site.laz"]);
    const bounds = makeVar("TAPE_BOUNDS").match(/-?\d+(\.\d+)?/g)!.map(Number);
    const points = job.inputs.find((i: { role: string }) => i.role === "points").summary.bounds;
    expect([points.minx, points.maxx, points.miny, points.maxy]).toEqual(bounds);
  });

  it("drew its vectors in this repo, inside the public tile, carrying nothing but a reviewed name", () => {
    const [minx, maxx, miny, maxy] = makeVar("TAPE_BOUNDS").match(/-?\d+(\.\d+)?/g)!.map(Number);
    const [w, s] = toLonLat([minx, miny]);
    const [e, n] = toLonLat([maxx, maxy]);
    const inside = ([lon, lat]: number[]) => lon >= w && lon <= e && lat >= s && lat <= n;
    for (const [file, names] of Object.entries(PUBLIC_DATASETS[tape.job].drawn)) {
      const fc = readJson(`scripts/tape-data/${file}`);
      expect(drawnExtras(fc, names), file).toEqual([]);
      for (const f of fc.features) {
        const coords = positions(f.geometry);
        expect(coords.length, file).toBeGreaterThan(0);
        expect(coords.every(inside), file).toBe(true);
      }
    }
    const overlays = Object.values(tape.overlays?.[tape.job] ?? {});
    for (const overlay of overlays) expect(overlay!.coords.every(inside)).toBe(true);
  });
});
