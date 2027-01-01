import { afterEach, describe, expect, it, vi } from "vitest";
import * as recipe from "../src/filter/recipe";
import { queuePrebuilds } from "../src/ops/built";
import { runQueueBatch } from "../src/sync/job";
import { isPrebuild, type QueueMessage } from "../src/types";
import { request, world, type World } from "./helpers";

/** Main filters are stored once for everyone, and built again after a deploy before anyone asks. */
const newCity = () => vi.stubGlobal("caches", { default: { match: async () => undefined, put: async () => {} } });
const version = (id: string) => ({ CF_VERSION_METADATA: { id, tag: "", timestamp: "2027-01-01T00:00:00Z" } });
const files = async (w: World) => (await w.env.FILTERS.list({ prefix: "built/", include: ["customMetadata"] })).objects;
const run = (w: World, body: QueueMessage) =>
  runQueueBatch({ messages: [{ body, attempts: 1, ack() {}, retry() {} }] } as unknown as MessageBatch<QueueMessage>, w.env, w.deps);

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("main filters built ahead", () => {
  it("builds a filter once for every location", async () => {
    newCity();
    const w = await world(version("v1"));
    const build = vi.spyOn(recipe, "applyRecipe");
    const a = await request(w, "/api/main-filter?look=ember&level=3&cls=Monk");
    const b = await request(w, "/api/main-filter?look=ember&level=3&cls=Monk");
    expect(build).toHaveBeenCalledTimes(1);
    expect(await b.text()).toBe(await a.text());
    expect(b.headers.get("x-filter-rev")).toBe(a.headers.get("x-filter-rev"));
  });

  it("doesn't store share codes, extra sounds or other text sizes", async () => {
    newCity();
    const w = await world(version("v1"));
    await request(w, "/api/main-filter?look=ember&level=3&size=large");
    expect(await files(w)).toHaveLength(0);
  });

  it("after a deploy, builds the used filters again, the used ones first, and removes the old files", async () => {
    newCity();
    const w = await world(version("v1"));
    await request(w, "/api/main-filter?look=ember&level=3");
    await request(w, "/api/main-filter?look=ember&level=6&cls=Monk");
    expect(await queuePrebuilds(w.env)).toBe(0); // nothing older than this version
    expect(await files(w)).toHaveLength(2);

    Object.assign(w.env, version("v2"));
    w.queue.sent = [];
    expect(await queuePrebuilds(w.env)).toBe(2);
    expect(await queuePrebuilds(w.env)).toBe(0); // once per deploy
    expect(await files(w)).toHaveLength(0);
    const jobs = w.queue.sent.filter(isPrebuild);
    for (const j of jobs) await run(w, j);
    expect((await files(w)).map((f) => f.customMetadata?.used)).toEqual(["0", "0"]);

    // A player gets the file without a build, and it counts as used from then on.
    const build = vi.spyOn(recipe, "applyRecipe");
    expect((await request(w, "/api/main-filter?look=ember&level=6&cls=Monk")).status).toBe(200);
    expect(build).not.toHaveBeenCalled();
    expect((await files(w)).filter((f) => f.customMetadata?.used === "1")).toHaveLength(1);
    Object.assign(w.env, version("v3"));
    w.queue.sent = [];
    await queuePrebuilds(w.env);
    expect(w.queue.sent.filter(isPrebuild)[0]!.path).toContain("cls=Monk");
  });

  it("counts a filter as used even where it was built ahead", async () => {
    const city = new Map<string, string>();
    vi.stubGlobal("caches", { default: {
      match: async (k: string) => (city.has(k) ? new Response(city.get(k)) : undefined),
      put: async (k: string, r: Response) => { city.set(k, await r.text()); },
    } });
    const w = await world(version("v1"));
    const path = "/api/main-filter?look=ember&level=3";
    await run(w, { kind: "prebuild", path });
    expect((await files(w)).map((f) => f.customMetadata?.used)).toEqual(["0"]);
    await request(w, path);
    expect((await files(w)).map((f) => f.customMetadata?.used)).toEqual(["1"]);
    expect(city.size).toBe(1);
  });

  it("removes every older file, however many this version already has", async () => {
    const w = await world(version("m"));
    const keys = ["a/1", ...Array.from({ length: 12 }, (_, i) => `m/${String(i).padStart(2, "0")}`), ...Array.from({ length: 12 }, (_, i) => `z/${String(i).padStart(2, "0")}`)].map((k) => `built/${k}`);
    const left = new Set(keys);
    // Pages of two files, as storage may return fewer than asked for.
    const list = async (o: { cursor?: string; startAfter?: string }) => {
      const after = [...left].sort((a, b) => (a < b ? -1 : 1)).filter((k) => k > (o.cursor ?? o.startAfter ?? ""));
      const objects = after.slice(0, 2).map((key) => ({ key, uploaded: new Date(0), customMetadata: {} }));
      return { objects, truncated: after.length > 2, cursor: objects.at(-1)?.key };
    };
    const env = { ...w.env, FILTERS: { list, delete: async (ks: string[]) => { for (const k of ks) left.delete(k); } } as unknown as R2Bucket };
    await queuePrebuilds(env);
    expect([...left].some((k) => k.startsWith("built/z/"))).toBe(true); // more than one run's worth
    await queuePrebuilds(env);
    await queuePrebuilds(env);
    expect([...left].filter((k) => !k.startsWith("built/m/"))).toEqual([]);
    expect([...left]).toHaveLength(12);
  });

  it("still answers when storage fails", async () => {
    newCity();
    const w = await world(version("v1"));
    const broken = new Proxy(w.env.FILTERS, { get: (t, k) => (k === "get" || k === "put" ? async () => { throw new Error("down"); } : Reflect.get(t, k)) });
    w.env = { ...w.env, FILTERS: broken };
    expect((await request(w, "/api/main-filter?look=ember&level=3")).status).toBe(200);
  });
});
