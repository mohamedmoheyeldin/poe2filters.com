#!/usr/bin/env node
// End-to-end test of the app's self-updater, on Linux, with a LOCAL test feed.
// Nothing is published and the real signing key is never used.
//
// What it proves, with the same updater code that ships:
//   1. an older build finds a newer version, checks its signature and installs it;
//   2. settings and installed filters are still there afterwards;
//   3. an update with a signature from another key is refused;
//   4. an update whose file was changed after signing is refused;
//   5. an update with no signature is refused.
//
// How: builds the app twice as an AppImage (version "old" and "new") with a throwaway signing key
// and the update address pointed at http://127.0.0.1, serves a latest.json from this script,
// and runs the old build with --self-update (the windowless mode the app itself uses).
//
//   node scripts/updater-selftest.ts            (needs the Tauri Linux libraries and xvfb)
//   .github/workflows/updater-selftest.yml      runs the same thing on GitHub ("Run workflow")
//
// The Windows and macOS hand check before a release is in docs/RELEASE.md.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { appendFileSync, chmodSync, copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const WORK = mkdtempSync(join(tmpdir(), "updater-selftest-"));
const PORT = Number(process.env.PORT ?? 48731);
const FEED_URL = `http://127.0.0.1:${PORT}`;
const OLD_VERSION = "0.0.1";
const NEW_VERSION = "99.0.0";

// The app's settings live under $HOME/.config, so everything started here gets a home of its own.
// Rust and npm keep their files under the real home folder: tell them where that is.
const HOME = join(WORK, "home");
const CONFIG = join(HOME, ".config", "poe2-filter-updater");
const env = {
  ...process.env,
  CARGO_HOME: process.env.CARGO_HOME ?? join(homedir(), ".cargo"),
  RUSTUP_HOME: process.env.RUSTUP_HOME ?? join(homedir(), ".rustup"),
  npm_config_cache: process.env.npm_config_cache ?? join(homedir(), ".npm"),
  HOME,
  XDG_CONFIG_HOME: join(HOME, ".config"),
  XDG_DATA_HOME: join(HOME, ".local", "share"),
};
const RUN_LOG = join(WORK, "run.log");
const KEYS = { good: join(WORK, "keys", "good.key"), other: join(WORK, "keys", "other.key") };
for (const dir of [HOME, join(WORK, "keys")]) mkdirSync(dir, { recursive: true });

const say = (text: string) => console.log(`\n== ${text}`);
function check(ok: boolean, problem: string) {
  if (ok) return;
  if (existsSync(RUN_LOG)) console.error(readFileSync(RUN_LOG, "utf8").split("\n").slice(-20).join("\n"));
  throw new Error(problem);
}
const text = (file: string) => readFileSync(file, "utf8").trim();
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Runs the Tauri command line tool. Its answer is hidden unless `show`; errors always show. */
function tauri(args: string[], { show = false, extraEnv = {} } = {}) {
  execFileSync(process.execPath, [join(ROOT, "node_modules", "@tauri-apps", "cli", "tauri.js"), ...args], {
    cwd: ROOT, env: { ...env, ...extraEnv }, stdio: ["ignore", show ? "inherit" : "ignore", "inherit"],
  });
}
const sign = (file: string, key: string) => {
  tauri(["signer", "sign", "-f", key, "-p", "", file]); // writes <file>.sig, over an older one
  return text(`${file}.sig`);
};

/** Builds the app as this version and returns its AppImage (the .sig is next to it). */
function build(version: string): string {
  const config = join(WORK, `override-${version}.json`);
  writeFileSync(config, JSON.stringify({
    version,
    plugins: { updater: { pubkey: text(`${KEYS.good}.pub`), endpoints: [`${FEED_URL}/latest.json`], dangerousInsecureTransportProtocol: true } },
  }));
  tauri(["build", "--bundles", "appimage", "--config", config], {
    show: true, extraEnv: { TAURI_SIGNING_PRIVATE_KEY: text(KEYS.good), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "" },
  });
  const made = join(ROOT, "src-tauri", "target", "release", "bundle", "appimage");
  const name = readdirSync(made).find((f) => f.includes(`_${version}_`) && f.endsWith(".AppImage"));
  if (!name) throw new Error(`no AppImage for version ${version} in ${made}`);
  const out = join(WORK, `build-${version}`);
  mkdirSync(out);
  const app = join(out, "app.AppImage");
  copyFileSync(join(made, name), app);
  copyFileSync(join(made, `${name}.sig`), `${app}.sig`);
  return app;
}

// ---- the local update feed ----
let update = { file: "", signature: "" };
const asked: string[] = [];
const feed = createServer((req, res) => {
  asked.push(req.url ?? "");
  if (req.url === "/latest.json") {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({
      version: NEW_VERSION, notes: "updater self-test", pub_date: "2026-01-01T00:00:00Z",
      platforms: { "linux-x86_64": { signature: update.signature, url: `${FEED_URL}/update.AppImage` } },
    }));
  } else if (req.url === "/update.AppImage") createReadStream(update.file).pipe(res);
  else res.writeHead(404).end();
});

// ---- the player's data: settings (keep_running off so the app exits after the check) and a filter ----
const MY_FILTER = "# a file the player keeps next to the settings\nShow\n";
function seedData() {
  rmSync(CONFIG, { recursive: true, force: true });
  mkdirSync(CONFIG, { recursive: true });
  writeFileSync(join(CONFIG, "settings.json"), '{"keep_running":false,"notify":false,"schedule":"manual"}');
  writeFileSync(join(CONFIG, "My Test.filter"), MY_FILTER);
}
/** The app may rewrite settings.json in its own layout, so this checks what it says, not its bytes. */
function dataKept() {
  return readFileSync(join(CONFIG, "My Test.filter"), "utf8") === MY_FILTER
    && JSON.parse(readFileSync(join(CONFIG, "settings.json"), "utf8")).keep_running === false;
}

/** Offers this update to a fresh copy of the old build; returns the app file's checksum afterwards. */
async function offer(old: string, file: string, signature: string): Promise<string> {
  seedData();
  update = { file, signature };
  const dir = join(WORK, "installed");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  const app = join(dir, "PoE2-Filter.AppImage");
  copyFileSync(old, app);
  chmodSync(app, 0o755);
  const log = openSync(RUN_LOG, "w");
  // No FUSE on CI runners: the AppImage unpacks itself. APPIMAGE still names the file to replace.
  const run = spawn("timeout", ["120", "xvfb-run", "-a", app, "--self-update"], { env: { ...env, APPIMAGE_EXTRACT_AND_RUN: "1" }, stdio: ["ignore", log, log] });
  await once(run, "exit"); // however it ends: the app file tells what happened
  closeSync(log);
  return sha(app);
}

async function main() {
  if (!existsSync(join(ROOT, "node_modules"))) execFileSync("npm", ["ci", "--no-audit", "--no-fund", "--ignore-scripts"], { cwd: ROOT, env, stdio: "inherit" });

  say("Throwaway signing keys (the real key is not involved)");
  for (const key of Object.values(KEYS)) tauri(["signer", "generate", "--ci", "-p", "", "-w", key]);

  say(`Building the old version (${OLD_VERSION})`);
  const older = build(OLD_VERSION);
  say(`Building the new version (${NEW_VERSION})`);
  const newer = build(NEW_VERSION);
  const [oldSha, newSha] = [sha(older), sha(newer)];
  check(oldSha !== newSha, "the two builds are the same file");

  say(`Local update feed on ${FEED_URL}`);
  feed.listen(PORT, "127.0.0.1");
  await once(feed, "listening");

  say("1+2. A properly signed update is found, verified and installed; data is kept");
  check((await offer(older, newer, text(`${newer}.sig`))) === newSha, "the signed update was not installed");
  check(dataKept(), "settings or filters changed during the update");
  check(asked.includes("/latest.json"), "the app never asked the feed");
  console.log("ok: installed file is the new version, settings.json and the filter are untouched");

  const refused = async (title: string, file: string, signature: string, problem: string) => {
    say(title);
    asked.length = 0;
    check((await offer(older, file, signature)) === oldSha, problem);
    check(asked.includes("/latest.json"), "the app never asked the feed");
    check(dataKept(), "data changed");
    console.log("ok: not installed");
  };
  await refused("3. Signed with another key: refused", newer, sign(newer, KEYS.other), "an update signed with the wrong key was installed");

  const goodSignature = sign(newer, KEYS.good);
  const tampered = join(WORK, "tampered.AppImage");
  copyFileSync(newer, tampered);
  appendFileSync(tampered, "X");
  await refused("4. File changed after signing (tampered): refused", tampered, goodSignature, "a tampered update was installed");
  await refused("5. No signature: refused", newer, "", "an unsigned update was installed");

  say("Updater self-test passed: 5 of 5");
}

try {
  await main();
} catch (e) {
  console.error(`\nFAILED: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  feed.close();
  feed.closeAllConnections();
}
