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
    for (const t of ["AccountWorkersInvocationsAdaptiveDimensions", "AccountWorkersInvocationsAdaptiveSum", "AccountWorkersInvocationsAdaptiveQuantiles", "AccountWorkersInvocationsScheduled"]) {
      const r = await q(`{ __type(name: "${t}") { fields { name } } }`);
      console.log("TMP", t, (r.data?.__type?.fields ?? []).map((f) => f.name).join(" "), JSON.stringify(r.errors ?? null));
    }
    const a = `viewer { accounts(filter: { accountTag: "${account}" }) {`;
    const win = `datetime_geq: "2026-12-29T12:00:00Z", datetime_leq: "2026-12-29T18:30:00Z"`;
    const dump = async (name, query) => { const r = await q(query); console.log("TMP", name, JSON.stringify(r.errors ?? null)); for (const x of Object.values(r.data?.viewer?.accounts?.[0] ?? {}).flat()) console.log("TMP", name, JSON.stringify(x)); };
    await dump("bad", `{ ${a} workersInvocationsAdaptive(limit: 300, filter: { ${win}, status: "exceededResources" }, orderBy: [datetimeMinute_ASC]) { sum { requests subrequests } quantiles { cpuTimeP50 cpuTimeP99 } dimensions { datetimeMinute } } } } }`);
    await dump("hour", `{ ${a} workersInvocationsAdaptive(limit: 300, filter: { ${win} }, orderBy: [datetimeHour_ASC]) { sum { requests subrequests } quantiles { cpuTimeP50 cpuTimeP75 cpuTimeP99 } dimensions { datetimeHour status } } } } }`);
    await dump("cron", `{ ${a} workersInvocationsScheduled(limit: 100, filter: { ${win} }) { cron status cpuTimeUs datetime } } } }`);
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
