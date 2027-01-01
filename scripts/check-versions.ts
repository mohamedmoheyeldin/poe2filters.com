#!/usr/bin/env node
// Players only see release names ("Version 1.0"), never build numbers. The app and the website keep
// their own names; this checks the app's name is the same everywhere it's written:
//   src-tauri/src/main.rs RELEASE_NAME  ==  newest release with a build in docs/CHANGELOG.md
//   src-tauri/tauri.conf.json version   ==  that release's build (what the updater compares)
//   src-tauri/Cargo.toml version        ==  tauri.conf.json version
//   cloud/public/editor.html footer     ==  SITE_VERSION in cloud/src/shared/version.ts
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const fail: string[] = [];

const rustName = read("src-tauri/src/main.rs").match(/const RELEASE_NAME: &str = "([^"]+)";/)?.[1];
// The newest release in the changelog that shipped an app build (docs/CHANGELOG.md).
const newest = /^## (.+?) - \d{4}-\d{2}-\d{2}\n<!-- build: ([\d.]+) -->/m.exec(read("docs/CHANGELOG.md"));
const name = newest?.[1];
const build = newest?.[2];
const conf = JSON.parse(read("src-tauri/tauri.conf.json")).version;
const cargo = read("src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)?.[1];

if (!rustName) fail.push("RELEASE_NAME not found in src-tauri/src/main.rs");
if (rustName !== name) fail.push(`App name differs: main.rs says "${rustName}", the changelog says "${name}"`);
if (build !== conf) fail.push(`Build differs: the changelog says ${build}, tauri.conf.json says ${conf}`);
if (cargo !== conf) fail.push(`Cargo.toml version ${cargo} isn't tauri.conf.json's ${conf}`);
if (/\b\d+\.\d+\.\d+\b/.test(rustName ?? "")) fail.push("RELEASE_NAME must be a name like \"Version 1.0\", not a build number");

const site = read("cloud/src/shared/version.ts").match(/SITE_VERSION = "([^"]+)"/)?.[1];
const editorFoot = read("cloud/public/editor.html").match(/<span class="p2-version">([^<]+)<\/span>/)?.[1];
if (!site || editorFoot !== site) fail.push(`The editor's footer says "${editorFoot}", the website is "${site}"`);

if (fail.length) {
  for (const f of fail) console.error(`✗ ${f}`);
  process.exit(1);
}
console.log(`Versions OK: app "${rustName}" (build ${conf}).`);
