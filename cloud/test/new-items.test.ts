import { describe, expect, it } from "vitest";
import { checkNewItems, itemChanges, itemNames, NAMES_KEY } from "../src/ops/new-items";
import { world } from "./helpers";

const list = (...names: string[]) => ({ result: [{ id: "Currency", entries: names.map((text, i) => ({ id: `i${i}`, text })) }] });
const START = ["Divine Orb", "Chaos Orb", "Crimson Iron", "Scarlet Hide", "Waystone (Tier 1)", "Bat Idol"];

async function mailbox(fail = false) {
  const sent: { subject: string; text: string }[] = [];
  const box = { fail };
  const w = await world({
    ALERT_EMAIL_TO: "owner@example.com",
    ALERT_EMAIL: { send: async (m: { subject: string; text: string }) => { if (box.fail) throw new Error("down"); sent.push(m); } },
  } as never);
  return { w, sent, box };
}

describe("new items after a game patch", () => {
  it("reads names without headings, placeholders, tiers and levels", () => {
    expect(itemNames({ result: [{ entries: [{ id: "sep", text: "Runes" }, { id: "a", text: "[DNT] x" }, { id: "b", text: "Waystone (Tier 2)" }, { id: "c", text: "Waystone (Tier 3)" }] }] })).toEqual(["Waystone"]);
  });

  it("knows what the rules already cover", () => {
    expect(itemChanges([], ["Sanguar Resin", "Essence of the Sanguar", "Legacy of Redbeak", "Waystone", "Brand New Orb"])).toEqual({ untiered: ["Brand New Orb"], gone: [] });
  });

  it("stores the first list quietly, then emails each change once", async () => {
    const { w, sent } = await mailbox();
    await checkNewItems(w.env, list(...START));
    await checkNewItems(w.env, list(...START));
    expect(sent).toHaveLength(0);
    await checkNewItems(w.env, list(...START, "Brand New Orb"));
    await checkNewItems(w.env, list(...START, "Brand New Orb"));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toBe("poe2filters.com: 1 new item in the game");
    expect(sent[0]!.text).toContain("Brand New Orb");
  });

  it("warns first about a named item that left the game", async () => {
    const { w, sent } = await mailbox();
    await checkNewItems(w.env, list(...START));
    await checkNewItems(w.env, list(...START.map((n) => (n === "Scarlet Hide" ? "Renamed Hide" : n))));
    expect(sent[0]!.subject).toContain("may have broken the filters");
    expect(sent[0]!.text).toMatch(/URGENT[\s\S]*Scarlet Hide[\s\S]*Renamed Hide/);
  });

  it("tries again when the email fails, and ignores half a list", async () => {
    const { w, sent, box } = await mailbox(true);
    await checkNewItems(w.env, list(...START));
    await checkNewItems(w.env, list(...START, "Brand New Orb"));
    box.fail = false;
    await checkNewItems(w.env, list(...START, "Brand New Orb"));
    expect(sent).toHaveLength(1);
    const before = await (await w.env.FILTERS.get(NAMES_KEY))!.text();
    await checkNewItems(w.env, list("Divine Orb"));
    expect(sent).toHaveLength(1);
    expect(await (await w.env.FILTERS.get(NAMES_KEY))!.text()).toBe(before);
  });
});
