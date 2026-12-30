// Runs the Cloudflare usage report (src/ops/usage-report.ts) for the "Cloudflare usage" GitHub
// Action: .github/workflows/cloudflare-usage.yml, docs/USAGE-ALERTS.md.
//
//   CF_ANALYTICS_TOKEN=... CF_ACCOUNT_ID=... node scripts/usage-report.mjs
//
// Writes the report to $GITHUB_STEP_SUMMARY (or prints it), adds annotations, and exits 1 when a
// free-plan limit is at 80% or more, or when Cloudflare's numbers can't be read. Read-only.
import { build } from "esbuild";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const token = process.env.CF_ANALYTICS_TOKEN?.trim();
const account = process.env.CF_ACCOUNT_ID?.trim();
const summary = process.env.GITHUB_STEP_SUMMARY;
const gh = Boolean(process.env.GITHUB_ACTIONS);
const note = (kind, msg) => console.log(gh ? `::${kind}::${msg.replace(/\r?\n/g, " ")}` : `${kind.toUpperCase()}: ${msg}`);

if (!token || !account) {
  const msg =
    "Cloudflare usage report is off: add the CF_ANALYTICS_TOKEN repository secret (and CLOUDFLARE_ACCOUNT_ID). Steps: docs/USAGE-ALERTS.md.";
  note("warning", msg);
  if (summary) appendFileSync(summary, `# Cloudflare usage\n\n${msg}\n`);
  process.exit(0);
}
if (!/^[0-9a-f]{32}$/i.test(account)) {
  note("error", "CLOUDFLARE_ACCOUNT_ID isn't a 32-character Cloudflare account ID.");
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), "usage-report-"));
const file = join(dir, "usage-report.mjs");
try {
  await build({ entryPoints: ["src/ops/usage-report.ts"], bundle: true, format: "esm", platform: "node", target: "node20", outfile: file, logLevel: "warning" });
  const { collect, buildReport } = await import(pathToFileURL(file).href);
  // TEMPORARY (removed before merge): what the CPU data can be split by, and the burst's timeline.
  {
    const q = async (query) => { const r = await fetch("https://api.cloudflare.com/client/v4/graphql", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query }) }); return r.json(); };
    const a = `viewer { accounts(filter: { accountTag: "${account}" }) {`;
    const rows = async (from, to, extra = "") => {
      const r = await q(`{ ${a} workersInvocationsAdaptive(limit: 5000, filter: { datetime_geq: "${from}", datetime_leq: "${to}" ${extra} }) { sum { requests } quantiles { cpuTimeP50 startupCpuTimeUsP50 responseBodySizeP50 memoryUsageBytesP50 wallTimeP50 } dimensions { datetime status eventType httpResponseStatus coloCode cacheStatus } } } } }`);
      if (r.errors) console.log("TMP", JSON.stringify(r.errors));
      return r.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive ?? [];
    };
    const table = (title, list, key) => {
      const m = new Map();
      for (const x of list) { const k = key(x); const e = m.get(k) ?? []; e.push(x); m.set(k, e); }
      const med = (xs) => xs.sort((p, z) => p - z)[Math.floor(xs.length / 2)];
      for (const [k, xs] of [...m].sort((p, z) => z[1].length - p[1].length).slice(0, 25)) {
        const cpu = xs.map((x) => x.quantiles.cpuTimeP50 / 1000);
        console.log("TMP", title, k, "rows", xs.length, "n", xs.reduce((t, x) => t + x.sum.requests, 0), "cpu med", med([...cpu]), "max", Math.max(...cpu), "over10", cpu.filter((c) => c > 10).length, "startup med", med(xs.map((x) => x.quantiles.startupCpuTimeUsP50 / 1000)));
      }
    };
    const size = (x) => { const s = x.quantiles.responseBodySizeP50; return s < 1000 ? "<1k" : s < 5000 ? "1-5k" : s < 15000 ? "5-15k" : s < 40000 ? "15-40k" : s < 70000 ? "40-70k" : s < 130000 ? "70-130k" : ">130k"; };
    const bad = await rows("2026-12-29T16:45:00Z", "2026-12-29T17:45:00Z", ', status: "exceededResources"');
    const win = await rows("2026-12-29T16:45:00Z", "2026-12-29T17:45:00Z");
    const day = await rows("2026-12-29T00:00:00Z", "2026-12-29T16:45:00Z");
    const d = (x) => x.dimensions;
    table("bad", bad, (x) => `${d(x).eventType}/${d(x).httpResponseStatus}/${d(x).coloCode}/${size(x)}/${d(x).cacheStatus}`);
    table("window-ok", win.filter((x) => d(x).status === "success"), (x) => `${d(x).eventType}/${d(x).httpResponseStatus}/${size(x)}`);
    table("window-ok-badcolos", win.filter((x) => d(x).status === "success" && bad.some((y) => d(y).coloCode === d(x).coloCode)), (x) => `${d(x).coloCode}/${size(x)}`);
    table("day", day, (x) => `${d(x).eventType}/${d(x).httpResponseStatus}/${size(x)}`);
    console.log("TMP gaps", bad.map((x) => d(x).datetime).sort().map((t, i, l) => (i ? Math.round((Date.parse(t) - Date.parse(l[i - 1])) / 1000) : 0)).join(" "));
  }
  const report = buildReport(await collect(fetch, token, account, Date.now()));
  if (summary) appendFileSync(summary, report.markdown + "\n");
  console.log(report.markdown);
  note("notice", report.headline);
  for (const w of report.warnings) note("warning", w);
  for (const f of report.failures) note("error", f);
  process.exitCode = report.failures.length ? 1 : 0;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
