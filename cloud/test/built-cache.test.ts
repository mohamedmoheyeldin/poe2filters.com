import { afterEach, describe, expect, it, vi } from "vitest";
import * as recipe from "../src/filter/recipe";
import { release, request, world } from "./helpers";

/** Finished filters are kept in Cloudflare's cache, so a repeated request doesn't build again. */
function fakeCache() {
  const kept = new Map<string, Response>();
  const cache = {
    match: async (k: string) => kept.get(k)?.clone(),
    put: async (k: string, r: Response) => void kept.set(k, r),
  };
  vi.stubGlobal("caches", { default: cache });
  return { kept, cache };
}
const LOOK = "/api/main-filter?look=ember&level=3";

async function site(id = "v1") {
  const w = await world({ CF_VERSION_METADATA: { id, tag: "", timestamp: "2026-12-30T00:00:00Z" } });
  await release(w, "a".repeat(40), "0.10.4");
  return w;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("finished filters are kept", () => {
  it("builds once, then answers the same file and headers", async () => {
    fakeCache();
    const w = await site();
    const build = vi.spyOn(recipe, "applyRecipe");
    const first = await request(w, LOOK);
    const second = await request(w, LOOK);
    expect(build).toHaveBeenCalledTimes(1);
    expect(second.status).toBe(200);
    for (const h of ["x-filter-name", "x-filter-rev", "cache-control", "content-type"]) expect(second.headers.get(h)).toBe(first.headers.get(h));
    expect(await second.text()).toBe(await first.text());
  });

  it("keeps different choices apart, and starts over with a new deploy", async () => {
    const { kept } = fakeCache();
    const w = await site();
    const all = await (await request(w, LOOK)).text();
    const monk = await (await request(w, `${LOOK}&cls=Monk`)).text();
    const strict = await (await request(w, "/api/main-filter?look=ember&level=6")).text();
    expect(new Set([all, monk, strict]).size).toBe(3);
    expect(kept.size).toBe(3);
    await request(await site("v2"), LOOK);
    expect(kept.size).toBe(4);
  });

  it("still answers when the cache fails", async () => {
    const { cache } = fakeCache();
    cache.match = async () => { throw new Error("down"); };
    cache.put = async () => { throw new Error("down"); };
    const res = await request(await site(), LOOK);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Show");
  });
});
