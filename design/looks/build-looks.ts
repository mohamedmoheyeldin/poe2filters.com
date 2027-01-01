#!/usr/bin/env node
/**
 * Turns design/looks/palettes-*.txt (one hand-written palette per line) into
 * cloud/src/filter/looks-more.ts. Each look also gets a build of its own (frame, fill, text, beams,
 * map icons, label sizes, alert sounds), picked so that it differs from every other look the way
 * cloud/test/look-distinct.test.ts asks. The pick is seeded by the look's id, so adding a palette at
 * the end never changes the looks before it.
 *
 *   node design/looks/build-looks.ts <existing.json> [--check]
 *
 * existing.json: the looks already in template.ts (id, ink, paper, hues, form, solidTop, sizes, S, A,
 * minimal), dumped from TEMPLATES before the new ones are added.
 * --check: write nothing, fail if looks-more.ts would change.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SeededRandom, seedFrom } from "../random.ts";

const HERE = import.meta.dirname;
const OUT = join(HERE, "..", "..", "cloud", "src", "filter", "looks-more.ts");
const SIZES: Record<string, number[]> = {
  even: [45, 42, 39, 36, 33, 30], steep: [45, 40, 35, 31, 28, 26], big: [45, 45, 44, 42, 40, 38],
  compact: [41, 38, 36, 34, 32, 30], tall: [45, 44, 42, 40, 37, 34], gentle: [44, 41, 38, 35, 32, 29],
};
const KEY = ["currency", "unique", "map", "gem", "gear"] as const;

interface Form { frame: string; fill: string; text: string; beams: string; icons: string; flare?: boolean; ghost?: boolean; value?: unknown; grow?: unknown; mark?: unknown }
/** What two looks are compared by. */
interface Look {
  id: string; ink: number[]; paper: number[]; hues: Record<(typeof KEY)[number], number[]>;
  form: Form; solidTop: boolean; sizes: number[]; S: string; A: string; minimal: boolean;
}

const rgb = (hex: string) => [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function colorDist(a: Look, b: Look) {
  return (dist(a.ink, b.ink) + dist(a.paper, b.paper) + KEY.reduce((n, k) => n + dist(a.hues[k], b.hues[k]), 0)) / (2 + KEY.length);
}

function shapeDist(a: Look, b: Look) {
  const fa = a.form, fb = b.form;
  return [
    ...(["frame", "fill", "text", "beams", "icons"] as const).map((k) => fa[k] !== fb[k]),
    a.solidTop !== b.solidTop,
    !same(a.sizes, b.sizes),
    a.S !== b.S || a.A !== b.A,
    a.minimal !== b.minimal,
    ...(["flare", "ghost", "value", "grow"] as const).map((k) => Boolean(fa[k]) !== Boolean(fb[k])),
    !same(fa.mark, fb.mark),
  ].filter(Boolean).length;
}

function ok(a: Look, b: Look) {
  const s = shapeDist(a, b), c = colorDist(a, b);
  return s >= 3 || (s >= 2 && c >= 40) || (s >= 1 && c >= 120);
}

/** One random build that suits the palette's tags. The order of the picks matters: it is what the seed repeats. */
function candidate(rng: SeededRandom, tags: string[]) {
  const [quiet, loud, minimal, sharp] = ["quiet", "loud", "minimal", "sharp"].map((t) => tags.includes(t));
  const by = <T>(calm: boolean, strong: boolean, a: T, b: T, c: T): T => (calm ? a : strong ? b : c);
  const frame = rng.choice(by(quiet || minimal, loud || sharp, ["none", "top"], ["bold", "full"], ["full", "bold", "none", "top"]));
  const fill = rng.choice(by(quiet || minimal, loud, ["glass", "ink", "tinted"], ["solid", "tinted", "glass"], ["tinted", "solid", "glass", "ink"]));
  const text = rng.choice(["hue", "hue", "plain"]);
  const beams = quiet ? "top" : loud ? "wide" : rng.choice(["normal", "normal", "top", "wide"]);
  const icons = rng.choice(minimal ? ["dot", "rank"] : ["kind", "kind", "rank", "dot"]);
  const size = rng.choice(by(quiet, loud, ["gentle", "compact", "even"], ["tall", "big", "steep"], Object.keys(SIZES)));
  const form: Form = { frame, fill, text, beams, icons };
  if (!quiet && rng.random() < 0.3) form.flare = true;
  if (!loud && rng.random() < 0.2) form.ghost = true;
  const alerts = Array.from({ length: 16 }, (_, i) => String(i + 1));
  const [S, A, B] = rng.sample(alerts, 3);
  const vols = by(quiet, loud, [220, 150, 0], [300, 300, 220], [300, 240, 140]);
  const others = rng.sample(alerts.filter((i) => i !== S && i !== A), 3);
  return { form, size, sizes: SIZES[size], solidTop: fill !== "ink" && rng.random() < 0.6, S, A, B, vols, by: others, tint: rng.choice([0.15, 0.25, 0.3, 0.4]) };
}

/** A list on one line, with a space after each comma. */
const oneLine = (row: unknown[]) => `[${row.map((v) => JSON.stringify(v)).join(", ")}]`;

const [existingFile] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!existingFile) {
  console.error("Usage: node design/looks/build-looks.ts <existing.json> [--check]");
  process.exit(2);
}
const done: Look[] = (JSON.parse(readFileSync(existingFile, "utf8")) as Look[]).map((e) => ({
  ...e,
  ink: e.ink.slice(0, 3),
  paper: e.paper.slice(0, 3),
  hues: Object.fromEntries(Object.entries(e.hues).map(([k, v]) => [k, v.slice(0, 3)])) as Look["hues"],
}));

const rows: unknown[][] = [];
let family = "";
for (const file of readdirSync(HERE).filter((f) => /^palettes-.*\.txt$/.test(f)).sort()) {
  for (const raw of readFileSync(join(HERE, file), "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("# family ")) family = line.split(/\s+/)[2].replace(/:+$/, "");
    if (!line || line.startsWith("#")) continue;
    const [id, name, tagline, ink, paper, cur, uni, map, gem, gear, tagList] = line.split("|");
    const tags = tagList.split(",");
    const base = {
      id, ink: rgb(ink), paper: rgb(paper), minimal: tags.includes("minimal"),
      hues: { currency: rgb(cur), unique: rgb(uni), map: rgb(map), gem: rgb(gem), gear: rgb(gear) },
    };
    const rng = new SeededRandom(seedFrom(id));
    let best: { score: number; look: Look & ReturnType<typeof candidate> } | undefined;
    for (let i = 0; i < 3000; i++) {
      const look = { ...base, ...candidate(rng, tags) };
      if (!done.every((d) => ok(look, d))) continue;
      const score = Math.min(...done.map((d) => shapeDist(look, d)));
      if (!best || score > best.score) best = { score, look };
      if (score >= 4) break;
    }
    if (!best) throw new Error(`no build fits ${id}`);
    const c = best.look, f = c.form;
    done.push(c);
    const spec = [f.frame, f.fill, f.text, f.beams, f.icons, ...(f.flare ? ["flare"] : []), ...(f.ghost ? ["ghost"] : [])].join(" ");
    const sounds = [c.S, c.A, c.vols[2] ? c.B : "-", ...c.vols, ...c.by].join(" ");
    rows.push([id, name, family, tagline, ink, paper, cur, uni, map, gem, gear, tags.join(","), spec, c.size, c.solidTop ? 1 : 0, c.tint, sounds]);
  }
}

const text = `/**
 * More looks, made by poe2filters.com: original palettes, one per line, each with a build of its own.
 * GENERATED by design/looks/build-looks.ts from design/looks/palettes-*.txt. Edit those, not this file.
 * Row: id, name, family, tagline, ink, paper, currency, unique, map, gem, gear (hex), tags,
 * form (frame fill text beams icons [flare] [ghost]), size profile, solid top, tint,
 * sounds (S A B volS volA volB, then the alerts for uniques, maps and fragments).
 */
export type MoreLookRow = [string, string, string, string, string, string, string, string, string, string, string, string, string, string, 0 | 1, number, string];

export const MORE_LOOK_ROWS: MoreLookRow[] = [
${rows.map((r) => `  ${oneLine(r)},\n`).join("")}];
`;
if (process.argv.includes("--check")) {
  if (readFileSync(OUT, "utf8") !== text) {
    console.error("looks-more.ts is out of date");
    process.exit(1);
  }
  console.log(`${rows.length} looks, up to date`);
} else {
  writeFileSync(OUT, text);
  console.log(`${rows.length} looks written`);
}
