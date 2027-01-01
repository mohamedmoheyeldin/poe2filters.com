// Builds the desktop app's window into ui/dist, the folder Tauri packs into the app
// ("frontendDist" in src-tauri/tauri.conf.json): the pages, styles, fonts and logo as they are, and
// ui/src/*.ts as plain .js with the types dropped. Nothing is bundled or minified, and nothing needs
// to be installed: Node does it all.
//
//   node scripts/build-app-ui.ts     ("npm run dev" and "npm run build" run it by themselves)
//
// "cargo build" and "cargo test" need it once first: the app can't be compiled without its window.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";

const UI = join(import.meta.dirname, "..", "ui");
const SRC = join(UI, "src");
const DIST = join(UI, "dist");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
for (const name of readdirSync(UI)) {
  if (name !== "src" && name !== "dist") cpSync(join(UI, name), join(DIST, name), { recursive: true });
}
const code = readdirSync(SRC).filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"));
for (const name of code) {
  // Types become spaces, so a line number in the app's console is the line in the .ts file.
  writeFileSync(join(DIST, name.replace(/\.ts$/, ".js")), stripTypeScriptTypes(readFileSync(join(SRC, name), "utf8")));
}

// A page that asks for a file that isn't there would open as a dead window: stop here instead.
for (const page of ["index.html", "alert.html"]) {
  for (const [, file] of readFileSync(join(DIST, page), "utf8").matchAll(/(?:src|href)="([\w-]+\.(?:js|css|png))"/g)) {
    readFileSync(join(DIST, file));
  }
}
console.log(`ui/dist: ${code.length} scripts built, pages and fonts copied`);
