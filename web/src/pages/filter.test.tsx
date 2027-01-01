import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import FilterPage from "./filter";

const answers = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).startsWith("/api/filters/")
    ? new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
    : new Response("{}", { status: 404 })));

beforeEach(() => history.replaceState(null, "", "/f/flt_p2femberstrict"));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("/f/<id> when the filter can't be loaded", () => {
  it("says the filter is gone only when the site answers 404", async () => {
    answers(404, { error: { code: "not_found", message: "No such filter" } });
    render(<FilterPage />);
    expect(await screen.findByText("This filter isn't here any more")).toBeTruthy();
  });

  it("offers to try again when the site is busy", async () => {
    answers(503, {});
    render(<FilterPage />);
    expect(await screen.findByText("This filter couldn't load right now")).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
    expect(screen.queryByText("This filter isn't here any more")).toBeNull();
  });
});
