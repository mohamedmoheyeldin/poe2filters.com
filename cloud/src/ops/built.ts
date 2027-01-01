/**
 * Finished main filters, kept in storage and built ahead of time.
 *
 * Building a filter takes up to about 50 ms of CPU and the free plan allows 10 ms a run, so each one
 * should be built as rarely as possible. Cloudflare's cache (routes/api.ts) is per location: the same
 * filter was still built once in every city that asked. Here the file is stored once, for everyone.
 *
 * - Key: built/<deploy>/<base and recipe>/<name>. A new deploy starts a new set, so a change to a look
 *   or to the build code never serves an older file.
 * - Only main and listed filters with the default sounds and text size: that is a limited number of
 *   files (a few GB if every single one were asked for). Share codes and other sizes use the cache only.
 * - After a deploy, the half-hourly run queues the filters players used on the version before, the
 *   ones asked for first at the front, and removes that version's files.
 */
import { getMeta, setMeta } from "../db/meta";
import type { Deps, Env, QueueMessage } from "../types";
import { log } from "../util/log";

const ROOT = "built/";
const DEPLOY_KEY = "built_deploy";
/** Each is one queue message (3 of the 10,000 free operations a day), so 600 operations per deploy. */
export const PREBUILD_MAX = 200;
/** Pages of 1,000 stored files read or removed in one run (a run may make 50 requests in all). */
const PAGES = 5;

/** Where a finished filter is stored, and the address that builds it. Null: not one we store. */
export interface Built { key: string; path: string }

export function builtFor(url: URL, deploy: string, rev: string, name: string): Built | null {
  const q = url.searchParams;
  if (url.pathname !== "/api/main-filter" || ["f", "pack", "lib", "size"].some((k) => q.get(k))) return null;
  const keep = new URLSearchParams();
  for (const k of ["look", "filter", "level", "cls"]) if (q.get(k)) keep.set(k, q.get(k)!);
  return { key: `${ROOT}${deploy}/${encodeURIComponent(rev)}/${encodeURIComponent(name)}`, path: `/api/main-filter?${keep}` };
}

const save = (env: Env, b: Built, text: string, used: boolean) =>
  env.FILTERS.put(b.key, text, { httpMetadata: { contentType: "text/plain; charset=utf-8" }, customMetadata: { path: b.path, used: used ? "1" : "0" } });

async function later(deps: Deps, work: Promise<unknown>): Promise<void> {
  const safe = work.catch((e) => log("built_store_failed", { error: String(e) }));
  if (deps.waitUntil) deps.waitUntil(safe);
  else await safe;
}

/** The stored file, or null. The first time a player gets a file that was built ahead, it's marked as used. */
export async function readBuilt(env: Env, deps: Deps, b: Built, ahead: boolean): Promise<string | null> {
  const obj = await env.FILTERS.get(b.key).catch(() => null);
  if (!obj) return null;
  const text = await obj.text();
  if (!ahead && obj.customMetadata?.used !== "1") await later(deps, save(env, b, text, true));
  return text;
}

export async function keepBuilt(env: Env, deps: Deps, b: Built, text: string, ahead: boolean): Promise<void> {
  await later(deps, save(env, b, text, !ahead));
}

/**
 * Files of every version but this one, and whether that is all of them. This version's files are
 * jumped over, so they never use up the pages: "0" is the character right after "/".
 */
async function storedBefore(env: Env, deploy: string): Promise<{ old: R2Object[]; all: boolean }> {
  const mine = `${ROOT}${deploy}/`;
  const old: R2Object[] = [];
  let from: { cursor?: string; startAfter?: string } = {};
  for (let i = 0; i < PAGES; i++) {
    const page = await env.FILTERS.list({ prefix: ROOT, ...from, include: ["customMetadata"] });
    old.push(...page.objects.filter((o) => !o.key.startsWith(mine)));
    if (!page.truncated) return { old, all: true };
    from = page.objects.at(-1)?.key.startsWith(mine) ? { startAfter: `${ROOT}${deploy}0` } : { cursor: page.cursor };
  }
  return { old, all: false };
}

/** Called by the half-hourly run. Does nothing unless the site was deployed since the last run. */
export async function queuePrebuilds(env: Env): Promise<number> {
  const deploy = env.CF_VERSION_METADATA?.id;
  if (!deploy) return 0;
  const before = await getMeta(env, DEPLOY_KEY);
  if (before === deploy) return 0;
  // Every older version's files, not only the last one's: two deploys can land between two runs.
  const { old, all } = await storedBefore(env, deploy);
  const used = (o: R2Object) => (o.customMetadata?.used === "1" ? 0 : 1);
  old.sort((a, b) => used(a) - used(b) || a.uploaded.getTime() - b.uploaded.getTime());
  const paths = [...new Set(old.map((o) => o.customMetadata?.path ?? ""))].filter((p) => p.startsWith("/api/main-filter?")).slice(0, PREBUILD_MAX);
  for (let i = 0; i < paths.length; i += 100) {
    await env.SYNC_QUEUE.sendBatch(paths.slice(i, i + 100).map((path) => ({ body: { kind: "prebuild", path } satisfies QueueMessage })));
  }
  for (let i = 0; i < old.length; i += 1000) await env.FILTERS.delete(old.slice(i, i + 1000).map((o) => o.key));
  // A very full set takes more than one run to remove: the mark is set once nothing old is left.
  if (all) await setMeta(env, DEPLOY_KEY, deploy);
  log("prebuild_queued", { files: paths.length, removed: old.length });
  return paths.length;
}
