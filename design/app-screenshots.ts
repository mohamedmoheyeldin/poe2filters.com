/**
 * Renders the desktop app's screenshots for /desktop (cloud/public/img/app/*.webp) from the real
 * window (ui/dist), with the Tauri backend mocked by sample data. Run: node scripts/build-app-ui.ts && node design/app-screenshots.ts
 * The release name in the pictures is the app's own (RELEASE_NAME in src-tauri/src/main.rs), so run it
 * after scripts/release.ts when a release changes what the pictures show.
 * (needs Playwright; its Chromium also turns the PNGs into webp, 1600 and 800 pixels wide).
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

// Playwright is installed on the machine, not in a package.json here, so it is looked up at run time.
const { chromium } = createRequire(import.meta.url)('playwright');
// A fresh private folder each run, not a fixed name under /tmp that another program could plant files in.
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'app-shots-'));
const DEST = path.join(import.meta.dirname, '..', 'cloud', 'public', 'img', 'app');
const RELEASE = /const RELEASE_NAME: &str = "([^"]+)"/.exec(fs.readFileSync(path.join(import.meta.dirname, '..', 'src-tauri', 'src', 'main.rs'), 'utf8'))?.[1];
const now = Math.floor(Date.now()/1000);
const view = {
  version: "0.8.0", release: RELEASE,
  folders: [{ path: "C:\\Users\\Exile\\Documents\\My Games\\Path of Exile 2", exists: true }],
  settings: { folder: null, schedule: "daily", notify: true, keep_edits: true, keep_running: true,
    site: [{ id: "flt_1", name: "Emberforge Torch", by: "poe2filters.com" }, { id: "code:1", name: "My Witch Leveling", by: "You", code: "x" }] },
  state: { installed: [],
    site: { flt_1: { file: "Emberforge Torch.filter", name: "Emberforge Torch", rev: "", sha: "" } },
    last_check: now-600, last_result: "3 filters up to date", last_ok: true, commit: "a1b2c3d4e5",
    changes: [{ title: "VERSION 0.10.4a", lines: ["New uniques from the latest patch are tiered.", "Fixed: some quest items were hidden on IV Torch.", "Exalted Orbs now play the louder drop sound."] }] },
};
const site = { items: [
  { id: "flt_1", slug: "emberforge-strict", source: "poe2filters", name: "Emberforge Torch", description: "Warm forge colors, loud drops for currency and uniques.", strictness: "strict", classes: ["Any"], swatch: ["#1a0f0a", "#ff962c", "#f6ce60", "#ec603a"] },
  { id: "flt_3", slug: "neon-rift-very-strict", source: "poe2filters", name: "Neon Rift Candle", description: "Bright neon labels for late maps.", strictness: "very-strict", classes: ["Any"], swatch: ["#0e0a20", "#ba84ff", "#46e6c8", "#ff925c"] },
], more: true };
// Adaptive Filtering as it looks once it's set up: on, confirmed, a Witch in the mid campaign.
const LOG = "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt";
const decision = {
  strictness: 1, phase: 1, pinned: false, character: "Exile", sure: "confirmed", class: "Witch", ascendancy: "Blood Mage", class_strength: 2, rules: [], key: "k", summary: "",
  status: "Mid campaign · Lv 38 · Witch → Blood Mage · Level: Balanced (Brazier) · Class: Medium",
  why: [
    { id: "", text: "Level Awareness: II Brazier strictness for the mid campaign.", shown_again: false },
    { id: "armor-off-attribute", text: "Armor and offhands without Energy Shield (normal, magic) are hidden: a Blood Mage rarely uses them.", shown_again: false },
    { id: "weapons-unusual", text: "Weapons a Blood Mage rarely uses (normal, magic) are dimmed.", shown_again: false },
  ],
  warnings: [],
};
const adaptive = {
  settings: { on: true, confirmed: true, look: "frost", log_file: null, experience: "played", hide_popup: true, migrated_from: "",
    tuning: { mode: "auto", intensity: 2, level_on: true, level_step: 2, class_on: true, class_step: 2, class_choice: "auto", valuables: true, pin: null, show_again: [], follow: "", hold_until_town: false },
    alert: { corner_on: true, corner: "top-right", seconds: 8, sound_on: true, volume: 60, tray_on: true, notify_on: true } },
  status: { log: LOG, decision, characters: [{ name: "Exile", class: "Blood Mage", level: 38, mine: true, intensity: null, pin: null }], last: "Mid campaign: II Brazier", last_at: now - 240, waiting: "", file: "Frostbound Auto.filter", reload_at: 0, history: [{ at: now - 240, what: "II Brazier", why: "Entered the mid campaign" }] },
  decision, log: LOG, file: "Frostbound Auto.filter", data_version: "2026.12.10-1",
  intensity_names: ["Gather Everything", "Relaxed", "Balanced", "Focused", "Maximum"],
  strictness_names: ["Bonfire", "Brazier", "Lantern", "Torch", "Candle", "Ember", "Spark"],
  classes: ["Warrior", "Mercenary", "Ranger", "Huntress", "Monk", "Witch", "Sorceress", "Druid", "Duelist", "Shadow"],
  item_classes: ["Body Armours", "Helmets", "Gloves", "Boots"], reload_path: "Options → Game → Item Filter",
};
void (async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1000, height: 720 }, deviceScaleFactor: 2 });
  await p.addInitScript(([view, site, adaptive]: [object, { items: { source: string }[] }, object]) => {
    const res: Record<string, unknown> = { load_view: view, cloud_view: null, site_browse: site, check_app_update: null, set_keep_running: view,
      adaptive_looks: { looks: [{ id: "ember", name: "Emberforge", description: "Warm charcoal labels with ember and gold accents. The poe2filters.com signature look.", swatch: ["#1a0f0a", "#ff962c", "#f6ce60", "#ec603a"] }, { id: "frost", name: "Frostbound", description: "Cold steel blues with ice-white text; warm amber only for the best drops.", swatch: ["#0a141e", "#8cdeff", "#ecf6ff", "#ffaa5a"] }, { id: "neon", name: "Neon Rift", description: "Violet and teal on deep indigo, bright and easy to read.", swatch: ["#0e0a20", "#ba84ff", "#46e6c8", "#ff925c"] }], classes: ["Warrior", "Mercenary", "Ranger", "Huntress", "Monk", "Witch", "Sorceress", "Druid", "Duelist", "Shadow"] },
      adaptive_view: adaptive,
      install_plan: { filters: [
        { file: "Emberforge Torch", site_name: "Emberforge Torch", installed: true },
        { file: "My Witch Leveling", site_name: "My Witch Leveling", installed: false }], remove: [] } };
    (window as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke: async (c: string, a: { source?: string }) => { if (c === "site_browse") return { items: site.items.filter((f) => f.source === a.source), more: a.source === "poe2filters" }; if (c in res) return res[c]; throw new Error("x"); } }, event: { listen: async () => () => {} }, window: { getCurrentWindow: () => ({ minimize(){}, toggleMaximize(){}, close(){}, startDragging(){}, onResized: async()=>()=>{}, isMaximized: async()=>false }) } };
  }, [view, site, adaptive]);
  p.on('pageerror', (e: Error) => console.log('ERR', e.message));
  await p.goto('file://' + path.join(import.meta.dirname, '..', 'ui', 'dist', 'index.html'));
  await p.waitForTimeout(800);
  // No version numbers or moving embers in the pictures.
  await p.addStyleTag({ content: '#footer { visibility: hidden; } .embers { display: none; }' });
  await p.screenshot({ path: path.join(OUT, 'app-top.png') });
  for (const [sel, name, page] of [['#keep-running', 'updates', 'settings'], ['#ad-onoff', 'match', 'filters'], ['#site-grid', 'site', 'filters']]) {
    await p.click(`.nav-btn[data-go=${page}]`);
    await p.evaluate((s: string) => { const e = document.querySelector(s)?.closest('section'); e?.scrollIntoView({ block: 'start' }); const g = document.getElementById('site-grid'); if (g) g.scrollTop = 0; }, sel);
    await p.waitForTimeout(400);
    await p.evaluate(() => { const g = document.getElementById('site-grid'); if (g) g.scrollTop = 0; });
    await p.waitForTimeout(100);
    await p.screenshot({ path: path.join(OUT, `app-${name}.png`) });
  }
  const shrink = await b.newPage();
  for (const n of ['top', 'updates', 'match', 'site']) {
    const png = `data:image/png;base64,${fs.readFileSync(path.join(OUT, `app-${n}.png`), 'base64')}`;
    const pictures: string[] = await shrink.evaluate(async (src: string) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return [1600, 800].map((width) => {
        const c = document.createElement('canvas');
        c.width = width;
        c.height = Math.round((img.height * width) / img.width);
        const g = c.getContext('2d')!;
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, c.width, c.height);
        return c.toDataURL('image/webp', 0.86);
      });
    }, png);
    for (const [i, file] of [`app-${n}.webp`, `app-${n}-800.webp`].entries()) fs.writeFileSync(path.join(DEST, file), Buffer.from(pictures[i].split(',')[1], 'base64'));
  }
  await b.close();
})();
