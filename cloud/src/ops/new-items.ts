/**
 * Tells the owner when a game patch adds, renames or removes items, from Grinding Gear Games' own item
 * list (the one art/icons.ts reads for the pictures). Two things matter to the filters:
 *
 *   - An item our rules NAME left the list. The game refuses a whole filter over one name it doesn't
 *     know, so this can mean no filter loads any more (Crimson Copper, patch 1.0.0c, December 2026).
 *   - A new item has no tier of ours. It still shows, through the loud "new and unknown items" rule.
 *
 * Each list is compared with the one before, so every change is emailed once. The filters are never
 * changed from here: a name on GGG's list can still be refused by the game, so a person checks first.
 */
import { knownNames, LEGACY_PREFIX } from "../filter/own/dictionary";
import type { StaticData } from "../art/icons";
import type { Env } from "../types";
import { log } from "../util/log";
import { sendEmail } from "./usage";

export const NAMES_KEY = "art/item-names.json";

/** "Waystone (Tier 3)" and "Thaumaturgic Flux (Level 8)": one item, ruled by its tier or level. */
const plain = (name: string) => name.replace(/ \((?:Level|Tier) \d+\)$/, "");
/** Matched by class or by part of the name (own/rules.ts), not by a list of names. */
const BY_RULE = new RegExp(`^(?:${LEGACY_PREFIX} |Waystone$|Uncut (?:Skill|Spirit|Support) Gem$|Thaumaturgic Flux$|Expedition Logbook$)`);

export function itemNames(data: StaticData): string[] {
  const out = new Set<string>();
  for (const g of data.result ?? []) {
    for (const e of g.entries ?? []) {
      // "sep" rows are headings in the list, and [DNT] marks the developers' placeholders.
      if (!e.text || String(e.id ?? "").startsWith("sep") || /^\[DNT\]|^INCOMPLETE/.test(e.text)) continue;
      out.add(plain(e.text));
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b));
}

export interface ItemChanges { untiered: string[]; gone: string[] }

export function itemChanges(before: string[], now: string[]): ItemChanges {
  const was = new Set(before);
  const is = new Set(now);
  const known = knownNames();
  return {
    untiered: now.filter((n) => !was.has(n) && !known.has(n) && !BY_RULE.test(n)),
    gone: before.filter((n) => !is.has(n) && known.has(n)),
  };
}

export function itemEmail(c: ItemChanges): { subject: string; text: string } {
  const list = (names: string[]) => names.map((n) => `  - ${n}`).join("\n");
  const parts: string[] = [];
  if (c.gone.length) {
    parts.push(`URGENT: the filters name these items, and they are no longer on the game's item list:\n${list(c.gone)}\n\nIf the game renamed or removed them, it refuses every filter that names them ("No base types found exactly matching"). Load a filter in the game now. If it fails, these names must come out of the filters and a release go out.`);
  }
  if (c.untiered.length) {
    parts.push(`New items without a tier:\n${list(c.untiered)}\n\nThey already show in the game, with the alert for unknown items. Give them a tier so they look like the rest.`);
  }
  parts.push('How to update the filters after a patch: docs/FILTER-TOOLBOX.md, "Keeping it current after a patch".');
  const count = c.untiered.length === 1 ? "1 new item" : `${c.untiered.length} new items`;
  return {
    subject: c.gone.length ? "poe2filters.com: a game patch may have broken the filters" : `poe2filters.com: ${count} in the game`,
    text: parts.join("\n\n"),
  };
}

/** Compares GGG's list with the stored one and emails what changed. The first run only stores it. */
export async function checkNewItems(env: Env, data: StaticData): Promise<ItemChanges | null> {
  const now = itemNames(data);
  const stored = await env.FILTERS.get(NAMES_KEY);
  const before = stored ? ((await stored.json().catch(() => null)) as string[] | null) : null;
  if (before && JSON.stringify(before) === JSON.stringify(now)) return null;
  // Half a list is an outage at the source, not a patch.
  if (before && now.length < before.length * 0.8) {
    log("new_items_short_list", { before: before.length, now: now.length });
    return null;
  }
  const changes = before ? itemChanges(before, now) : null;
  if (changes && (changes.untiered.length || changes.gone.length)) {
    log("new_items", { ...changes });
    const { subject, text } = itemEmail(changes);
    // Not sent (and alerts are set up): keep the old list, so the next check tries again.
    if (!(await sendEmail(env, subject, text)) && env.ALERT_EMAIL && env.ALERT_EMAIL_TO?.trim()) return changes;
  }
  await env.FILTERS.put(NAMES_KEY, JSON.stringify(now), { httpMetadata: { contentType: "application/json" } });
  return changes;
}
