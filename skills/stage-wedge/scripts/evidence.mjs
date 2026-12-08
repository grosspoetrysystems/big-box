#!/usr/bin/env node
// @ts-check
// Stage Wedge evidence helper. Copy to tools/evidence.mjs; the project owns it afterwards.
// Needs Node 22 or newer on the machine (built-ins only; the project need not be JavaScript).
// Pi tracing additionally needs @langfuse/pi-observability-plugin installed.
//
//   new     [run flags]                                  start a run record (prints id and TRACEPARENT)
//   check   <run> <criterion> -- <command…>              deterministic verdict from the command's exit code
//   assess  <run> <criterion> <pass|fail|uncertain> --rubric <file> --assessor <name> --reason <text>
//   compare [--descriptive] <run-a> <run-b>              per-criterion comparison; refuses uncontrolled pairs
//                                                        unless --descriptive, which labels the result uncontrolled
//   trace   [--capture-content | --disabled] [run flags] -- pi <args…>
//   export  <run>                                        shareable summary: ids, revision, verdicts; no content
//
// Run flags: --experiment <id> --condition <name> --hypothesis <text> --input <file> (repeatable) --varies <field,…>
//            --mutates-source  (the run's subject edits the tree, e.g. an agent; checks then judge its output)
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Explicit floor: Node 18 and 20 are end-of-life; a runtime nobody tests must not produce evidence.
if (Number(process.versions.node.split('.')[0]) < 22) {
  process.stderr.write(`evidence: needs Node 22 or newer (found v${process.versions.node})\n`);
  process.exit(1);
}

const VERDICTS = ['pass', 'fail', 'uncertain'];
const CONTROLLED = ['inputs', 'revision', 'runtime', 'platform', 'harness'];
const home = resolve(process.env.STAGE_WEDGE_HOME || join(homedir(), '.local/share/stage-wedge'));
const sha256 = (/** @type {string | Buffer} */ v) => createHash('sha256').update(v).digest('hex');
const print = (/** @type {unknown} */ v) => process.stdout.write(`${JSON.stringify(v, null, 2)}\n`);
const fail = (/** @type {string} */ m) => { throw new Error(m); };

function endpoint(value = process.env.STAGE_WEDGE_ENDPOINT || 'http://127.0.0.1:3037') {
  const u = new URL(value);
  // Lite has no authentication and the Pi plugin falls back to Langfuse Cloud: only an explicit loopback origin is allowed.
  if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || u.username || u.password || u.pathname !== '/' || u.search || u.hash)
    fail('Endpoint must be http://127.0.0.1:<port>, with no credentials, path, query or fragment');
  return u.origin;
}

function git(/** @type {string[]} */ args) {
  const r = spawnSync('git', args, { encoding: 'utf8' });
  return r.status === 0 ? r.stdout : null;
}
function revision() {
  const commit = git(['rev-parse', 'HEAD'])?.trim() ?? null;
  const diff = commit ? git(['diff', 'HEAD', '--binary']) : null;
  const untracked = (git(['ls-files', '--others', '--exclude-standard', '-z']) ?? '').split('\0').filter(Boolean).sort();
  // Same commit with different uncommitted edits (tracked or new files) is not the same revision.
  const untrackedSha256 = untracked.length ? sha256(untracked.map(f => `${f}\0${existsSync(f) ? sha256(readFileSync(f)) : ''}`).join('\n')) : null;
  return { commit, dirty: diff === null ? null : Boolean(diff || untracked.length), diffSha256: diff ? sha256(diff) : null, untracked: untracked.length > 0, untrackedSha256 };
}
const sameSource = (/** @type {any} */ r) => JSON.stringify([r?.commit, r?.diffSha256, r?.untrackedSha256 ?? (r?.untracked ? 'unhashed' : null)]);

function runFile(/** @type {string} */ id) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id ?? '')) fail('Invalid run reference: expected a complete run UUID');
  return join(home, 'runs', `${id}.json`);
}
function load(/** @type {string} */ id) {
  const file = runFile(id);
  if (!existsSync(file)) fail(`No run ${id} in ${home}`);
  return JSON.parse(readFileSync(file, 'utf8'));
}
function save(/** @type {any} */ run) {
  mkdirSync(join(home, 'runs'), { recursive: true, mode: 0o700 });
  const file = runFile(run.id);
  writeFileSync(`${file}.tmp`, `${JSON.stringify(run, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

function parseRunFlags(/** @type {string[]} */ args) {
  /** @type {any} */ const flags = { inputs: [], varies: [], mutatesSource: false };
  for (let i = 0; i < args.length; i++) {
    const [key, value] = [args[i], args[i + 1]];
    if (key === '--mutates-source') { flags.mutatesSource = true; continue; }
    if (!['--experiment', '--condition', '--hypothesis', '--input', '--varies'].includes(key)) fail(`Unknown option: ${key}`);
    if (value === undefined) fail(`${key} needs a value`);
    if (key === '--input') flags.inputs.push(value);
    else if (key === '--varies') flags.varies = value.split(',').filter(Boolean);
    else flags[key.slice(2)] = value;
    i++;
  }
  if (flags.varies.some((/** @type {string} */ v) => !CONTROLLED.includes(v))) fail(`--varies accepts: ${CONTROLLED.join(', ')}`);
  if (flags.mutatesSource && !flags.experiment) fail('--mutates-source only applies to an experiment run');
  if ((flags.experiment || flags.condition) && !(flags.experiment && flags.condition && flags.hypothesis)) fail('An experiment run needs --experiment, --condition and --hypothesis');
  return flags;
}

function newRun(/** @type {string} */ source, /** @type {any} */ flags, /** @type {string | null} */ harness = null) {
  const top = git(['rev-parse', '--show-toplevel'])?.trim();
  // Run records inside the working tree would show up as source changes and make every check look like drift.
  // Compare real paths: git reports the resolved top level (e.g. /private/var on macOS); home may not exist yet.
  let real = home, rest = '';
  while (!existsSync(real) && dirname(real) !== real) { rest = join(basename(real), rest); real = dirname(real); }
  real = join(realpathSync(real), rest);
  if (top && `${real}/`.startsWith(`${top}/`) && spawnSync('git', ['check-ignore', '-q', '--no-index', join(real, 'runs', 'run.json')]).status !== 0)
    fail(`STAGE_WEDGE_HOME (${home}) is inside this repository and not git-ignored. Put it outside the checkout, or ignore it.`);
  const run = {
    schemaVersion: 1, id: randomUUID(), source, harness, project: process.env.STAGE_WEDGE_PROJECT || (top ? basename(top) : null),
    revision: revision(), runtime: process.version, platform: `${process.platform}-${process.arch}`,
    traceId: randomBytes(16).toString('hex'), rootSpanId: randomBytes(8).toString('hex'),
    startedAt: new Date().toISOString(),
    inputs: Object.fromEntries(flags.inputs.map((/** @type {string} */ f) => [f, sha256(readFileSync(f))])),
    experiment: flags.experiment ? { id: flags.experiment, condition: flags.condition, hypothesis: flags.hypothesis, varies: flags.varies, mutatesSource: flags.mutatesSource } : null,
    evaluations: [], limitations: [],
  };
  save(run);
  return run;
}

const traceparent = (/** @type {any} */ run) => `00-${run.traceId}-${run.rootSpanId}-01`;

/** @returns {Promise<{code: number | null, signal: NodeJS.Signals | null}>} */
function child(/** @type {string} */ command, /** @type {string[]} */ args, /** @type {NodeJS.ProcessEnv} */ env) {
  return new Promise((done, reject) => {
    const proc = spawn(command, args, { env, stdio: 'inherit' });
    /** @type {NodeJS.Signals[]} */ const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    const forward = signals.map(s => /** @type {[NodeJS.Signals, () => void]} */ ([s, () => { proc.kill(s); }]));
    for (const [s, fn] of forward) process.on(s, fn);
    const cleanup = () => { for (const [s, fn] of forward) process.off(s, fn); };
    proc.once('error', e => { cleanup(); reject(e); });
    proc.once('exit', (code, signal) => { cleanup(); done({ code, signal }); });
  });
}
function exitLike(/** @type {{code: number | null, signal: NodeJS.Signals | null}} */ r) {
  if (r.signal) process.kill(process.pid, r.signal);
  else process.exitCode = r.code ?? 1;
}

async function health(/** @type {string} */ origin) {
  try {
    const res = await fetch(`${origin}/api/public/health`, { redirect: 'error', signal: AbortSignal.timeout(2000) });
    if (!res.ok || (await res.json()).status !== 'OK') fail('unexpected health response');
  } catch (e) { fail(`Local collector unavailable at ${origin}: ${e.message}. Start it first (see references/observation.md).`); }
}
const auth = { authorization: `Basic ${btoa('pk-lf-local:sk-lf-local')}` };

// The run record is canonical; the score copy only makes verdicts visible in the Lite viewer. Deterministic id: retries overwrite.
async function mirror(/** @type {any} */ run, /** @type {any} */ v) {
  if (!run.collector) return null;
  const h = sha256(`${run.id}|${v.criterion}|${v.kind}|${v.at}`);
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
  try {
    const res = await fetch(`${run.collector}/api/public/scores`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(2000),
      headers: { 'content-type': 'application/json', ...auth },
      body: JSON.stringify({ id, traceId: run.traceId, name: v.criterion, value: v.verdict, dataType: 'CATEGORICAL',
        source: v.kind === 'human' ? 'ANNOTATION' : 'API', comment: v.evidence,
        metadata: { run: run.id, kind: v.kind, evaluator: v.evaluator, rubricSha256: v.rubricSha256 ?? null } }) });
    return res.ok ? id : null;
  } catch { return null; }
}
async function addVerdict(/** @type {any} */ run, /** @type {any} */ v) {
  v.liteScoreId = await mirror(run, v);
  const fresh = load(run.id); // re-read: another command may have appended meanwhile
  fresh.evaluations.push(v);
  save(fresh);
  return v;
}

async function emitSpan(/** @type {any} */ run, /** @type {number} */ startMs, /** @type {number} */ endMs, /** @type {string | undefined} */ error) {
  const nanos = (/** @type {number} */ ms) => `${BigInt(Math.round(ms)) * 1000000n}`;
  const span = { traceId: run.traceId, spanId: run.rootSpanId, name: `${run.harness} invocation`, kind: 1,
    startTimeUnixNano: nanos(startMs), endTimeUnixNano: nanos(endMs),
    attributes: [{ key: 'stage_wedge.run.id', value: { stringValue: run.id } }],
    status: error ? { code: 2, message: error } : { code: 1 } };
  const res = await fetch(`${run.collector}/api/public/otel/v1/traces`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'stage-wedge' } }] }, scopeSpans: [{ scope: { name: 'stage-wedge' }, spans: [span] }] }] }) });
  if (!res.ok) fail(`OTLP ingestion failed: HTTP ${res.status}`);
}

function findPlugin() {
  // Walk up from this file only: the plugin is executed inside Pi, so the working directory must not supply it.
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    const p = join(dir, 'node_modules/@langfuse/pi-observability-plugin/src/index.ts');
    if (existsSync(p)) return p;
    if (dirname(dir) === dir) return null;
  }
}

async function trace(/** @type {string[]} */ args) {
  const split = args.indexOf('--');
  if (split < 0 || args[split + 1] !== 'pi') fail('Usage: trace [--capture-content | --disabled] [run flags] -- pi <args…>');
  const opts = args.slice(0, split), piArgs = args.slice(split + 2);
  const disabled = opts.includes('--disabled') || process.env.STAGE_WEDGE_TRACING === 'false';
  const consent = opts.includes('--capture-content');
  const flags = parseRunFlags(opts.filter(o => o !== '--disabled' && o !== '--capture-content'));
  if (disabled) return exitLike(await child('pi', piArgs, { ...process.env, LANGFUSE_TRACING_ENABLED: 'false' }));
  if (!consent) fail('The Pi plugin records prompts, responses and tool input/output. Pass --capture-content to consent, or --disabled.');
  const plugin = findPlugin();
  if (!plugin) fail('Missing @langfuse/pi-observability-plugin next to this script (see references/observation.md)');
  const origin = endpoint();
  await health(origin);
  const run = newRun('pi', flags, 'pi');
  run.collector = origin;
  run.limitations.push('Content captured in full; image upload off.', 'Nested pi joins the trace only with pi -e "$STAGE_WEDGE_PI_EXTENSION".');
  save(run);
  process.stderr.write(`stage-wedge run ${run.id}\n`);
  const startMs = Date.now();
  /** @type {{code: number | null, signal: NodeJS.Signals | null} | undefined} */ let result;
  try {
    result = await child('pi', ['-e', plugin, ...piArgs], {
      ...process.env, TELEMETRY_ENABLED: 'false', DO_NOT_TRACK: '1',
      LANGFUSE_BASE_URL: origin, LANGFUSE_HOST: origin, LANGFUSE_PUBLIC_KEY: 'pk-lf-local', LANGFUSE_SECRET_KEY: 'sk-lf-local',
      LANGFUSE_TRACING_ENABLED: 'true', LANGFUSE_MEDIA_UPLOAD_ENABLED: 'false', LANGFUSE_TRACING_ENVIRONMENT: 'local',
      LANGFUSE_RELEASE: run.revision.commit ?? 'unversioned',
      LANGFUSE_PI_PARENT_TRACE_ID: run.traceId, LANGFUSE_PI_PARENT_SPAN_ID: run.rootSpanId, LANGFUSE_PI_PARENT_SESSION_ID: '', LANGFUSE_PI_PARENT_DEPTH: '0',
      STAGE_WEDGE_PI_EXTENSION: plugin, STAGE_WEDGE_RUN_ID: run.id, TRACEPARENT: traceparent(run),
    });
  } finally {
    const fresh = load(run.id);
    fresh.endedAt = new Date().toISOString();
    fresh.endRevision = revision(); // the tree as the subject left it; --mutates-source checks must judge exactly this
    fresh.execution = result ?? { error: 'failed to start pi' };
    const error = !result ? 'failed to start' : result.signal ? `signal ${result.signal}` : result.code ? `exit ${result.code}` : undefined;
    try { await emitSpan(fresh, startMs, Date.now(), error); } catch (e) { fresh.limitations.push(`Invocation span not recorded: ${e.message}`); }
    try {
      const res = await fetch(`${origin}/api/public/v2/observations?traceId=${fresh.traceId}&limit=1000`, { headers: auth, signal: AbortSignal.timeout(5000) });
      const rows = /** @type {any[]} */ ((await res.json()).data ?? []);
      fresh.observations = { count: rows.length, errors: rows.filter(r => r.level === 'ERROR').length, generations: rows.filter(r => r.type === 'GENERATION').length,
        tools: rows.filter(r => r.type === 'TOOL').length, sessionIds: [...new Set(rows.map(r => r.sessionId).filter(Boolean))] };
    } catch (e) { fresh.limitations.push(`Readback failed: ${e.message}`); }
    save(fresh);
  }
  exitLike(result);
}

async function check(/** @type {string[]} */ args) {
  const [id, criterion, sep, command, ...rest] = args;
  if (!criterion || sep !== '--' || !command) fail('Usage: check <run> <criterion> -- <command…>');
  const run = load(id);
  // The state the command runs against, recorded before it can write anything.
  const before = revision(), cwd = git(['rev-parse', '--show-prefix'])?.trim() ?? null;
  const start = performance.now();
  const r = await child(command, rest, { ...process.env, STAGE_WEDGE_RUN_ID: run.id, TRACEPARENT: traceparent(run) });
  await addVerdict(run, { criterion, kind: 'deterministic', evaluator: [command, ...rest].join(' '),
    verdict: r.code === 0 ? 'pass' : 'fail', actual: { code: r.code, signal: r.signal, elapsedMs: Math.round(performance.now() - start) },
    cwd, evidence: `run:${run.id}`, revision: before, at: new Date().toISOString() });
  exitLike(r);
}

async function assess(/** @type {string[]} */ args) {
  const [id, criterion, verdict, ...rest] = args;
  const opts = Object.fromEntries(rest.flatMap((a, i) => a.startsWith('--') ? [[a.slice(2), rest[i + 1]]] : []));
  if (!VERDICTS.includes(verdict) || !opts.rubric || !opts.assessor?.trim() || !opts.reason?.trim())
    fail('Usage: assess <run> <criterion> <pass|fail|uncertain> --rubric <file> --assessor <name> --reason <text>');
  const rubricText = readFileSync(opts.rubric, 'utf8');
  const rubric = JSON.parse(rubricText);
  if (typeof rubric[criterion] !== 'string') fail(`Rubric ${opts.rubric} has no entry for criterion "${criterion}"`);
  const run = load(id);
  print(await addVerdict(run, { criterion, kind: 'human', evaluator: opts.assessor, verdict, reason: opts.reason,
    rubric: rubric[criterion], rubricFile: opts.rubric, rubricSha256: sha256(rubricText), evidence: `run:${run.id}`, revision: revision(), at: new Date().toISOString() }));
}

// What makes two verdicts comparable: the same kind of judgement by the same means.
// Deterministic: the same command from the same directory. Human: the same rubric text for that criterion.
function method(/** @type {any} */ e) {
  if (e.kind === 'deterministic') return `command \`${e.evaluator}\` in ${e.cwd || './'}`;
  if (e.kind === 'human') return `human rubric sha256:${sha256(e.rubric ?? '').slice(0, 12)}`;
  return String(e.kind);
}

function compare(/** @type {any} */ a, /** @type {any} */ b, descriptive = false) {
  const x = a.experiment, y = b.experiment;
  const problems = [];
  const varies = new Set([...(x?.varies ?? []), ...(y?.varies ?? [])]);
  let la = x?.condition ?? a.id, lb = y?.condition ?? b.id;
  if (la === lb) lb = `${lb} (second run)`;
  if (!x || !y) problems.push('both runs need an experiment (--experiment, --condition, --hypothesis)');
  else {
    if (x.id !== y.id) problems.push('different experiments');
    if (x.condition === y.condition) problems.push('same condition on both sides');
    if (x.hypothesis !== y.hypothesis) problems.push('different hypotheses');
    if (JSON.stringify([...x.varies].sort()) !== JSON.stringify([...y.varies].sort())) problems.push('different --varies declarations');
    if (Boolean(x.mutatesSource) !== Boolean(y.mutatesSource)) problems.push('different --mutates-source declarations');
    const value = (/** @type {any} */ r, /** @type {string} */ f) => f === 'revision' ? sameSource(r.revision) : JSON.stringify(r[f]);
    for (const f of CONTROLLED) if (!x.varies.includes(f) && value(a, f) !== value(b, f)) problems.push(`${f} differs but was not declared with --varies`);
    if (!x.varies.includes('revision') && (a.revision.dirty === null || a.revision.untracked || b.revision.untracked)) problems.push('revision is not reproducible (no git, or untracked files)');
  }
  const latest = (/** @type {any} */ r) => Object.fromEntries(r.evaluations.map((/** @type {any} */ e) => [e.criterion, e]));
  const [ea, eb] = [latest(a), latest(b)];
  const criteria = [...new Set([...Object.keys(ea), ...Object.keys(eb)])].sort();
  const missing = criteria.filter(c => !ea[c] || !eb[c]);
  if (!criteria.length) problems.push('no verdicts to compare');
  if (missing.length) problems.push(`criteria judged on one side only: ${missing.join(', ')}`);
  for (const c of criteria) if (ea[c] && eb[c] && method(ea[c]) !== method(eb[c]))
    problems.push(`${c}: evaluated by different methods (${la}: ${method(ea[c])}; ${lb}: ${method(eb[c])})`);
  // A check judges the source its run started from; a run whose subject edits the tree is judged on what the
  // subject left (recorded by `trace`). Any other edit before the check is drift.
  const qualifications = [];
  for (const [r, ev, label] of /** @type {const} */ ([[a, ea, la], [b, eb, lb]])) {
    const mutating = Boolean(r.experiment?.mutatesSource);
    if (mutating && !r.endRevision) qualifications.push(`${label}: manual run with --mutates-source, so edits made after its subject finished cannot be detected`);
    const expected = mutating ? r.endRevision : r.revision;
    for (const e of Object.values(ev)) if (e.kind === 'deterministic' && expected && sameSource(e.revision) !== sameSource(expected))
      problems.push(mutating
        ? `${e.criterion} on ${label} was evaluated at a different revision than its subject left (edited after the run finished?)`
        : `${e.criterion} on ${label} was evaluated at a different revision than the run started at (declare --mutates-source if the run's subject edits the tree)`);
  }
  if (x?.mutatesSource && y?.mutatesSource) qualifications.push('Both subjects changed the source (--mutates-source): verdicts judge each run\'s output; start revisions are the control.');
  const inputsUnverified = !varies.has('inputs') && !Object.keys(a.inputs ?? {}).length && !Object.keys(b.inputs ?? {}).length;
  if (inputsUnverified) qualifications.push('Inputs were not declared on either run, so their equivalence is unknown. Pin them with --input to make them a control.');
  const controls = Object.fromEntries(CONTROLLED.map(f => [f, varies.has(f) ? 'declared to vary' : 'held']));
  if (inputsUnverified) controls.inputs = 'unverified: no --input on either run';
  const at = (/** @type {any} */ e) => e?.revision ? sha256(sameSource(e.revision)).slice(0, 12) : null;
  if (problems.length && !descriptive) fail(`Not a controlled comparison:\n- ${problems.join('\n- ')}\n(Use compare --descriptive to see the verdicts side by side, labelled uncontrolled.)`);
  const assessors = criteria.filter(c => ea[c]?.kind === 'human' && eb[c]?.kind === 'human' && ea[c].evaluator !== eb[c].evaluator);
  return {
    comparison: problems.length ? 'descriptive' : qualifications.length ? 'qualified' : 'controlled',
    ...(problems.length ? { problems } : {}), ...(qualifications.length ? { qualifications } : {}),
    experiment: x?.id ?? null, hypothesis: x?.hypothesis ?? null, controls,
    conditions: { [la]: a.id, [lb]: b.id },
    criteria: criteria.map(c => ({ criterion: c, [la]: ea[c]?.verdict ?? null, [lb]: eb[c]?.verdict ?? null,
      kinds: [...new Set([ea[c]?.kind, eb[c]?.kind].filter(Boolean))], evaluatedAt: { [la]: at(ea[c]), [lb]: at(eb[c]) },
      ...(ea[c] && eb[c] && method(ea[c]) === method(eb[c]) ? { method: method(ea[c]) } : { methods: { [la]: ea[c] && method(ea[c]), [lb]: eb[c] && method(eb[c]) } }) })),
    limitations: [...new Set([...a.limitations, ...b.limitations, 'One run per condition is a demonstration, not a result.',
      ...(varies.has('revision') ? ['Files inside the repository (tests, fixtures) may differ along with the revision; pin them with --input to hold them fixed.'] : []),
      ...(assessors.length ? [`Different human assessors for: ${assessors.join(', ')}.`] : [])])],
    note: problems.length
      ? 'UNCONTROLLED: this lists verdicts side by side only. It is not evidence that the condition caused any difference.'
      : 'Read each criterion separately. There is no aggregate score; time and cost are not criteria unless the hypothesis says so.' };
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case 'new': { const run = newRun('manual', parseRunFlags(args)); print({ id: run.id, TRACEPARENT: traceparent(run), file: runFile(run.id) }); break; }
    case 'check': await check(args); break;
    case 'assess': await assess(args); break;
    case 'compare': { const ids = args.filter(x => x !== '--descriptive'); print(compare(load(ids[0]), load(ids[1]), args.includes('--descriptive'))); break; }
    case 'trace': await trace(args); break;
    case 'export': {
      const r = load(args[0]);
      print({ id: r.id, source: r.source, harness: r.harness, revision: { commit: r.revision.commit, dirty: r.revision.dirty }, traceId: r.traceId,
        experiment: r.experiment && { id: r.experiment.id, condition: r.experiment.condition }, execution: r.execution && { code: r.execution.code, signal: r.execution.signal },
        verdicts: r.evaluations.map((/** @type {any} */ e) => ({ criterion: e.criterion, kind: e.kind, verdict: e.verdict, at: e.at })),
        note: 'Omits content, reasons, rubric text, commands, inputs and paths. Review identifiers before sharing.' });
      break;
    }
    default: fail('Commands: new, check, assess, compare, trace, export (see the header of this file)');
  }
}

main().catch(e => { process.stderr.write(`evidence: ${e.message}\n`); process.exitCode = 1; });
