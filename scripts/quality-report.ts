#!/usr/bin/env node
// Writes the pull request's quality report: one comment on the pull request, updated in place,
// and the same text on the run's summary page. Called by the "Quality report" job in
// .github/workflows/ci.yml after every other stage has finished.
//
// What it shows:
// - SonarQube Cloud: the quality gate and each of its conditions, the three ratings (A to E),
//   new issues by severity, coverage and duplication on new code, and the whole project's numbers
// - every test stage: result, tests passed / failed / skipped, and line coverage where measured
//
// It only reads: the totals the test jobs kept (folder given as the first argument), SonarQube
// Cloud's API, and the results of the jobs before it. Nothing here can fail a pull request: when
// a number can't be read the report says "n/a" and the job still passes.
//
//   node scripts/quality-report.ts <folder with the downloaded totals>
//   node scripts/quality-report.ts --demo        prints a sample report (no network)

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MARKER = '<!-- poe2filters-quality-report -->';
const PROJECT = 'mohamedmoheyeldin_poe2-filters';
const SONAR = 'https://sonarcloud.io';
const env = process.env;
const demo = process.argv.includes('--demo');
const inputDir = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'report-input';

// ── Small helpers ───────────────────────────────────────────────────────────────────────────

/** A number as the APIs give it: a number, text, or missing. */
type Num = number | string | null | undefined;
type Measures = Record<string, string | undefined>;
interface Condition { status: string; metricKey: string; comparator?: string; errorThreshold?: string; actualValue?: string }
interface Gate { status: string; conditions?: Condition[] }
interface Sonar { gate: Gate | null; fresh: Measures; issues: { total: number; severities: Record<string, number> } | null; whole: Measures }
type SonarState = keyof typeof WHY_NO_NUMBERS | 'ready' | 'unreadable';
interface Job { result?: string; outputs?: Record<string, string> }
type Results = Record<string, Job | undefined>;
interface Totals { passed: number; failed: number; skipped: number; flaky?: number }
interface ReportData { results: Results; sonar: Sonar | null; sonarState: SonarState; pr: string | number | undefined; sha: string; runUrl: string }

const num = (v: Num) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const pct = (v: Num, digits = 1) => num(v)?.toFixed(digits).concat('%') ?? 'n/a';
const count = (v: Num) => num(v)?.toLocaleString('en-US') ?? 'n/a';
/** Text from sonarcloud.io goes into Markdown, so only plain words and numbers get through. */
const plain = (v: unknown) => String(v ?? '').replace(/[^\w .%-]/g, '').slice(0, 60);

/** A ten-step bar that reads the same in light and dark mode: ████████░░ */
function bar(percent: Num) {
  const n = num(percent);
  if (n === null) return '';
  const filled = Math.max(0, Math.min(10, Math.round(n / 10)));
  return `\`${'█'.repeat(filled)}${'░'.repeat(10 - filled)}\``;
}

/** SonarQube ratings are 1 (best) to 5. */
function rating(v: Num) {
  const n = num(v);
  if (n === null) return '⚪ n/a';
  const i = Math.max(1, Math.min(5, Math.round(n)));
  return `${['', '🟢', '🟢', '🟡', '🟠', '🔴'][i]} **${' ABCDE'[i]}**`;
}

function readJson<T>(...path: string[]): T | null {
  const file = join(...path);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** Line coverage from an lcov file: lines hit / lines found. */
function lcovLines(...path: string[]) {
  const file = join(...path);
  if (!existsSync(file)) return null;
  let found = 0;
  let hit = 0;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('LF:')) found += Number(line.slice(3)) || 0;
    else if (line.startsWith('LH:')) hit += Number(line.slice(3)) || 0;
  }
  return found ? (hit / found) * 100 : null;
}

// ── SonarQube Cloud ─────────────────────────────────────────────────────────────────────────

async function sonarGet<T>(path: string, params: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(path, SONAR);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const headers: Record<string, string> = env.SONAR_TOKEN ? { Authorization: `Bearer ${env.SONAR_TOKEN}` } : {};
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${url.pathname} answered ${res.status}`);
  return (await res.json()) as T;
}

/** The scan only uploads; the numbers exist once sonarcloud.io has finished its own task. */
async function waitForAnalysis(taskId: string | undefined, triesLeft = 36): Promise<string> {
  if (!taskId) return 'unknown';
  if (triesLeft <= 0) return 'timeout';
  try {
    const { task } = await sonarGet<{ task?: { status: string } }>('/api/ce/task', { id: taskId });
    if (task && ['SUCCESS', 'FAILED', 'CANCELED'].includes(task.status)) return task.status;
  } catch (err) {
    console.log(`Waiting for the analysis: ${(err as Error).message}`);
  }
  await new Promise((r) => setTimeout(r, 5000));
  return waitForAnalysis(taskId, triesLeft - 1);
}

/** { metric: value } from a measures answer, whichever of the three shapes the API used. */
interface MeasuresAnswer { component?: { measures?: { metric: string; value?: string; period?: { value?: string }; periods?: { value?: string }[] }[] } }
function measures(answer: MeasuresAnswer | null) {
  const out: Measures = {};
  for (const m of answer?.component?.measures ?? []) {
    out[m.metric] = m.value ?? m.period?.value ?? m.periods?.[0]?.value;
  }
  return out;
}

async function readSonar(pr: string | undefined): Promise<Sonar> {
  const safe = async <T>(label: string, call: () => Promise<T>) => {
    try {
      return await call();
    } catch (err) {
      console.log(`SonarQube Cloud, ${label}: ${(err as Error).message}`);
      return null;
    }
  };
  const [gate, fresh, issues, whole] = await Promise.all([
    safe('quality gate', () => sonarGet<{ projectStatus?: Gate }>('/api/qualitygates/project_status', { projectKey: PROJECT, pullRequest: pr })),
    safe('new code', () =>
      sonarGet<MeasuresAnswer>('/api/measures/component', {
        component: PROJECT,
        pullRequest: pr,
        metricKeys:
          'new_coverage,new_lines_to_cover,new_duplicated_lines_density,new_lines,new_violations,new_security_hotspots,new_reliability_rating,new_security_rating,new_maintainability_rating',
      }),
    ),
    safe('issues', () =>
      sonarGet<{ total?: number; paging?: { total?: number }; facets?: { property: string; values?: { val: string; count: number }[] }[] }>('/api/issues/search', { componentKeys: PROJECT, pullRequest: pr, resolved: 'false', facets: 'severities', ps: 1 }),
    ),
    safe('whole project', () =>
      sonarGet<MeasuresAnswer>('/api/measures/component', {
        component: PROJECT,
        metricKeys:
          'alert_status,coverage,duplicated_lines_density,bugs,vulnerabilities,code_smells,security_hotspots,reliability_rating,security_rating,sqale_rating,ncloc',
      }),
    ),
  ]);
  const severities: Record<string, number> = {};
  for (const v of issues?.facets?.find((f) => f.property === 'severities')?.values ?? []) severities[v.val] = v.count;
  return {
    gate: gate?.projectStatus ?? null,
    fresh: measures(fresh),
    issues: issues ? { total: issues.total ?? issues.paging?.total ?? 0, severities } : null,
    whole: measures(whole),
  };
}

type Kind = 'rating' | 'percent' | 'count';
const CONDITION_NAMES: Record<string, [name: string, kind: Kind]> = {
  new_reliability_rating: ['Reliability rating', 'rating'],
  new_security_rating: ['Security rating', 'rating'],
  new_maintainability_rating: ['Maintainability rating', 'rating'],
  new_coverage: ['Coverage', 'percent'],
  new_duplicated_lines_density: ['Duplication', 'percent'],
  new_security_hotspots_reviewed: ['Security hotspots reviewed', 'percent'],
  new_violations: ['New issues', 'count'],
};

const SHOW: Record<Kind, (v: Num) => string> = { rating, percent: (v) => pct(v), count };
const MARK: Record<string, string> = { OK: '✅', ERROR: '❌' };
const GATE: Record<string, string> = { OK: '✅ **Passed**', ERROR: '❌ **Failed**' };
const PROJECT_GATE: Record<string, string> = { OK: '✅ Passed', ERROR: '❌ Failed' };
const WHY_NO_NUMBERS = {
  'no-token': 'The scan needs a secret that this pull request may not read (pull requests from forks and from Dependabot), so it was skipped.',
  skipped: 'The scan did not run for this commit.',
  failed: 'The scan ran but sonarcloud.io could not finish the analysis. The log of the "SonarQube Cloud scan" job has the reason.',
  timeout: 'sonarcloud.io was still working on the analysis when this report was written. The numbers are on its own page.',
};

function conditionRow(c: Condition) {
  const [name, kind]: [string, Kind] = CONDITION_NAMES[c.metricKey] ?? [plain(String(c.metricKey).replace(/^new_/, '').replaceAll('_', ' ')), 'count'];
  const show = SHOW[kind];
  let need = '';
  if (c.errorThreshold !== undefined) {
    const side = c.comparator === 'LT' ? 'at least' : 'at most';
    need = `${side} ${show(c.errorThreshold).replaceAll('**', '')}`;
  }
  const actual = c.actualValue === undefined ? 'no new code to measure' : show(c.actualValue);
  return `| ${MARK[c.status] ?? '⚪'} ${name} | ${actual} | ${need} |`;
}

function gateCell(gate: Gate | null) {
  if (!gate) return '⚪ n/a';
  return GATE[gate.status] ?? `⚪ ${plain(gate.status)}`;
}

/** "**19** · 🟠 3 high · 🟡 13 medium" */
function issuesCell(sonar: Sonar) {
  const sev = sonar.issues?.severities ?? {};
  const all: [dot: string, name: string, n: number | undefined][] = [
    ['🔴', 'blocker', sev.BLOCKER],
    ['🟠', 'high', sev.CRITICAL],
    ['🟡', 'medium', sev.MAJOR],
    ['🔵', 'low', sev.MINOR],
    ['⚪', 'info', sev.INFO],
  ];
  const parts = all
    .filter(([, , n]) => num(n))
    .map(([dot, name, n]) => `${dot} ${count(n)} ${name}`);
  const total = num(sonar.issues?.total) ?? num(sonar.fresh.new_violations);
  return [`**${count(total)}**`, ...parts].join(' · ');
}

function coverageCell(fresh: Measures) {
  const toCover = num(fresh.new_lines_to_cover);
  if (!toCover) return 'no new lines that tests can reach';
  return `${bar(fresh.new_coverage)} **${pct(fresh.new_coverage)}** of ${count(toCover)} new lines that tests can reach`;
}

function duplicationCell(fresh: Measures) {
  if (!num(fresh.new_lines)) return 'no new code to measure';
  return `**${pct(fresh.new_duplicated_lines_density)}** of ${count(fresh.new_lines)} new lines`;
}

function conditionLines(gate: Gate | null) {
  if (!gate?.conditions?.length) return [];
  return [
    '<details><summary>What the quality gate asks for</summary>',
    '',
    '| Condition | This pull request | Needs |',
    '|---|---|---|',
    ...gate.conditions.map(conditionRow),
    '',
    '</details>',
    '',
  ];
}

function wholeProjectLines(w: Measures) {
  if (!Object.keys(w).length) return [];
  const coverage = num(w.coverage) === null ? 'n/a' : `${bar(w.coverage)} ${pct(w.coverage)}`;
  const totals = [
    `${count(w.ncloc)} lines of code`,
    `${count(w.bugs)} bugs`,
    `${count(w.vulnerabilities)} vulnerabilities`,
    `${count(w.code_smells)} code smells`,
    `${count(w.security_hotspots)} security hotspots`,
  ].join(' · ');
  return [
    '<details><summary>The whole project (main)</summary>',
    '',
    '| Quality gate | Security | Reliability | Maintainability | Coverage | Duplication |',
    '|:--:|:--:|:--:|:--:|:--:|:--:|',
    `| ${PROJECT_GATE[w.alert_status ?? ''] ?? '⚪ n/a'} | ${rating(w.security_rating)} | ${rating(w.reliability_rating)} | ${rating(w.sqale_rating)} | ${coverage} | ${pct(w.duplicated_lines_density)} |`,
    '',
    totals,
    '',
    '</details>',
    '',
  ];
}

function sonarSection(sonar: Sonar | null, state: SonarState, pr: string | number | undefined) {
  const link = `${SONAR}/summary/new_code?id=${PROJECT}&pullRequest=${pr}`;
  const lines = ['### Code quality', ''];
  if (state !== 'ready' || !sonar) {
    const why = (WHY_NO_NUMBERS as Record<string, string>)[state] ?? 'The numbers could not be read from sonarcloud.io.';
    lines.push(`> ⚪ ${why} [Open SonarQube Cloud](${link})`, '');
    return { lines, failed: false };
  }
  const f = sonar.fresh;
  lines.push(
    '| Quality gate | Security | Reliability | Maintainability |',
    '|:--:|:--:|:--:|:--:|',
    `| ${gateCell(sonar.gate)} | ${rating(f.new_security_rating)} | ${rating(f.new_reliability_rating)} | ${rating(f.new_maintainability_rating)} |`,
    '',
    '| In the code this pull request changes | |',
    '|---|---|',
    `| New issues | ${issuesCell(sonar)} |`,
    `| Coverage | ${coverageCell(f)} |`,
    `| Duplication | ${duplicationCell(f)} |`,
    `| Security hotspots to review | **${count(f.new_security_hotspots)}** |`,
    '',
    ...conditionLines(sonar.gate),
    ...wholeProjectLines(sonar.whole),
    `[See every detail on SonarQube Cloud](${link})`,
    '',
  );
  return { lines, failed: sonar.gate?.status === 'ERROR' };
}

// ── Tests ───────────────────────────────────────────────────────────────────────────────────

const RESULT: Record<string, string> = {
  success: '✅ Passed',
  failure: '❌ Failed',
  cancelled: '⚪ Canceled', // GitHub's own spelling: us-english-ok
  skipped: '➖ Not needed',
};

function vitestTotals(dir: string): Totals | null {
  const r = readJson<{ numPassedTests: number; numFailedTests: number; numPendingTests?: number; numTodoTests?: number }>(inputDir, dir, 'results.json');
  if (!r) return null;
  return { passed: r.numPassedTests, failed: r.numFailedTests, skipped: (r.numPendingTests ?? 0) + (r.numTodoTests ?? 0) };
}

function playwrightTotals(dir: string): Totals | null {
  const s = readJson<{ stats?: { expected?: number; flaky?: number; unexpected?: number; skipped?: number } }>(inputDir, dir, 'totals.json')?.stats;
  if (!s) return null;
  return { passed: (s.expected ?? 0) + (s.flaky ?? 0), failed: s.unexpected ?? 0, skipped: s.skipped ?? 0, flaky: s.flaky ?? 0 };
}

type Stage = [name: string, result: string | undefined, totals: Totals | null, coverage: number | null, whySkipped: string];
function stageRow(...[name, result, totals, coverage, whySkipped]: Stage) {
  let text = RESULT[result ?? ''] ?? '⚪ n/a';
  if (result === 'skipped' && whySkipped && name !== 'Quick checks') text += ` <sub>(${whySkipped})</sub>`;
  let passed = '';
  if (totals) passed = count(totals.passed);
  if (totals?.flaky) passed += ` <sub>(${count(totals.flaky)} on a second try)</sub>`;
  const failed = totals ? count(totals.failed) : '';
  const skipped = totals ? count(totals.skipped) : '';
  const lines = coverage === null ? '' : [bar(coverage), pct(coverage)].join(' ');
  return `| ${name} | ${text} | ${passed} | ${failed} | ${skipped} | ${lines} |`;
}

// "Cloud tests" and "Site quality" each run two rounds in one job; the job reports how each
// round ended (success, failure or skipped). Without that, the job's own result stands for both.
function part(job: Job | undefined, key: string) {
  const own = job?.outputs?.[key];
  if (own) return own;
  return job?.result === 'success' ? 'skipped' : job?.result;
}

function testSection(results: Results) {
  const stages: Stage[] = [
    ['Quick checks', results.quick?.result, null, null, 'spelling, changelog, release names, design tokens'],
    ['Web page tests', part(results.cloud, 'web'), vitestTotals('coverage-web'), lcovLines(inputDir, 'coverage-web', 'lcov.info'), 'no website changes'],
    ['Worker tests', part(results.cloud, 'worker'), vitestTotals('coverage-cloud'), lcovLines(inputDir, 'coverage-cloud', 'lcov.info'), 'no website changes'],
    ['App tests (Windows, macOS, Linux)', results.app?.result, null, lcovLines(inputDir, 'coverage-app', 'lcov.info'), 'no app changes'],
    ['Accessibility and keyboard', part(results.site, 'a11y'), playwrightTotals('totals-a11y'), null, 'no website changes'],
    ['End-to-end tests (UI and API)', part(results.site, 'e2e'), playwrightTotals('totals-e2e'), null, 'no website changes'],
  ];
  const lines = ['### Tests', '', '| Stage | Result | Passed | Failed | Skipped | Line coverage |', '|---|---|--:|--:|--:|---|'];
  for (const stage of stages) lines.push(stageRow(...stage));
  lines.push('');
  return { lines, failed: stages.some(([, result]) => result === 'failure') };
}

// ── The report ──────────────────────────────────────────────────────────────────────────────

function build({ results, sonar, sonarState, pr, sha, runUrl }: ReportData) {
  const tests = testSection(results);
  const quality = sonarSection(sonar, sonarState, pr);
  const failed = tests.failed || quality.failed;
  const running = Object.values(results).some((r) => r?.result === 'cancelled'); // us-english-ok
  let title = '✅ Quality report: all good';
  if (running) title = '⚪ Quality report: the run was stopped';
  if (failed) title = '❌ Quality report: needs attention';
  return [
    MARKER,
    `## ${title}`,
    '',
    `<sub>Commit \`${String(sha).slice(0, 7)}\` · [full run with logs and reports](${runUrl}) · this comment updates itself with every push</sub>`,
    '',
    ...quality.lines,
    ...tests.lines,
  ].join('\n');
}

async function github<T>(method: string, path: string, body?: object): Promise<T> {
  const res = await fetch(`${env.GITHUB_API_URL ?? 'https://api.github.com'}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`GitHub ${method} ${path} answered ${res.status}`);
  return (await res.json()) as T;
}

interface Comment { id: number; body?: string; user?: { type?: string } }
async function postComment(repo: string, pr: string, body: string) {
  let mine: Comment | null = null;
  for (let page = 1; page <= 10 && !mine; page++) {
    const comments = await github<Comment[]>('GET', `/repos/${repo}/issues/${pr}/comments?per_page=100&page=${page}`);
    mine = comments.find((c) => c.user?.type === 'Bot' && c.body?.includes(MARKER)) ?? null;
    if (comments.length < 100) break;
  }
  if (mine) await github('PATCH', `/repos/${repo}/issues/comments/${mine.id}`, { body });
  else await github('POST', `/repos/${repo}/issues/${pr}/comments`, { body });
  console.log(mine ? 'Updated the report comment.' : 'Posted the report comment.');
}

function demoData(): ReportData {
  return {
    results: { quick: { result: 'success' }, cloud: { result: 'success', outputs: { web: 'success', worker: 'success' } }, app: { result: 'skipped' }, site: { result: 'success', outputs: { a11y: 'success', e2e: 'success' } } },
    sonarState: 'ready',
    sonar: {
      gate: {
        status: 'OK',
        conditions: [
          { status: 'OK', metricKey: 'new_reliability_rating', comparator: 'GT', errorThreshold: '1', actualValue: '1' },
          { status: 'OK', metricKey: 'new_security_rating', comparator: 'GT', errorThreshold: '1', actualValue: '1' },
          { status: 'OK', metricKey: 'new_maintainability_rating', comparator: 'GT', errorThreshold: '1', actualValue: '1' },
          { status: 'OK', metricKey: 'new_coverage', comparator: 'LT', errorThreshold: '80', actualValue: '86.4' },
          { status: 'OK', metricKey: 'new_duplicated_lines_density', comparator: 'GT', errorThreshold: '3', actualValue: '0.0' },
        ],
      },
      fresh: { new_coverage: '86.4', new_lines_to_cover: '118', new_duplicated_lines_density: '0.0', new_lines: '240', new_violations: '2', new_security_hotspots: '0', new_reliability_rating: '1.0', new_security_rating: '1.0', new_maintainability_rating: '1.0' },
      issues: { total: 2, severities: { MAJOR: 1, MINOR: 1 } },
      whole: { alert_status: 'OK', coverage: '54.1', duplicated_lines_density: '2.3', bugs: '3', vulnerabilities: '0', code_smells: '412', security_hotspots: '5', reliability_rating: '3.0', security_rating: '1.0', sqale_rating: '1.0', ncloc: '48210' },
    },
    pr: 1,
    sha: '0123abc',
    runUrl: 'https://github.com/mohamedmoheyeldin/poe2filters.com/actions',
  };
}

/** The numbers from sonarcloud.io, and why they are missing when they are. */
async function sonarForReport(results: Results, pr: string | undefined): Promise<Pick<ReportData, 'sonar' | 'sonarState'>> {
  const scan = results.sonar?.result;
  if (scan === 'failure') return { sonar: null, sonarState: 'failed' };
  if (scan !== 'success') return { sonar: null, sonarState: 'skipped' };
  if (env.SONAR_SCANNED !== 'true') return { sonar: null, sonarState: 'no-token' };
  const task = await waitForAnalysis(env.SONAR_TASK);
  if (task === 'FAILED' || task === 'CANCELED') return { sonar: null, sonarState: 'failed' };
  if (task === 'timeout') return { sonar: null, sonarState: 'timeout' };
  const sonar = await readSonar(pr);
  const readable = sonar.gate || Object.keys(sonar.fresh).length;
  return { sonar, sonarState: readable ? 'ready' : 'unreadable' };
}

function earlierResults(): Results {
  try {
    return JSON.parse(env.RESULTS || '{}');
  } catch {
    console.log('The results of the earlier jobs could not be read.');
    return {};
  }
}

async function main() {
  if (demo) {
    console.log(build(demoData()));
    return;
  }
  const pr = env.PR;
  const repo = env.GITHUB_REPOSITORY;
  const results = earlierResults();
  const { sonar, sonarState } = await sonarForReport(results, pr);

  const body = build({
    results,
    sonar,
    sonarState,
    pr,
    sha: env.HEAD_SHA || env.GITHUB_SHA || '',
    runUrl: `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${repo}/actions/runs/${env.GITHUB_RUN_ID}`,
  });
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${body}\n`);
  else console.log(body);

  if (env.CAN_COMMENT === 'true' && env.GH_TOKEN && pr && repo) await postComment(repo, pr, body);
  else console.log('No comment for this pull request (fork or Dependabot): the report is on the summary page.');
}

try {
  await main();
} catch (err) {
  // The report is information only: it never fails the pull request.
  console.log(`::warning::The quality report could not be written: ${(err as Error).message}`);
}
