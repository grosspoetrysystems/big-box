# Evidence

## The run record

There is one JSON file per run, written to `$STAGE_WEDGE_HOME/runs/<id>.json` (default `~/.local/share/stage-wedge`, mode 600). It lives outside the repository on purpose: it can name local paths and assessor reasons.

| Field | Meaning |
|---|---|
| `id` | This run, one invocation. It is not a session, an agent, a task or an experiment. |
| `source`, `harness` | `manual` or `pi`, and the harness used, if any |
| `project` | `STAGE_WEDGE_PROJECT`, or the Git top-level directory name |
| `revision` | `{commit, dirty, diffSha256, untracked, untrackedSha256}` at creation. Each verdict records the revision it was judged at; a `check` records it before its command runs. |
| `endRevision` | Traced runs only: the tree as the subject left it. `--mutates-source` checks must match it. |
| `runtime`, `platform` | Node version, plus OS and architecture |
| `traceId`, `rootSpanId` | The W3C trace this run owns (`TRACEPARENT` = `00-<traceId>-<rootSpanId>-01`) |
| `inputs` | `{path: sha256}` for each `--input` |
| `experiment` | `{id, condition, hypothesis, varies, mutatesSource}` or `null` |
| `execution`, `observations` | Traced runs only: exit code or signal, plus counts read back from the collector (generations, tools, errors, session IDs) |
| `evaluations` | Verdicts: `{criterion, kind, evaluator, verdict, evidence, at, …}`. `kind` is `deterministic` or `human`. |
| `limitations` | Known gaps for this run |

## Citing

PRs, gate reports and ADRs cite references, never transcripts:

```
stage-wedge:<run-id>  trace:<traceId>  commit:<sha>
```

`node tools/evidence.mjs export <run>` prints a shareable summary: IDs, revision, experiment and condition, exit status and verdicts. It leaves out reasons, rubric text, commands, inputs and paths. Review it before pasting it anywhere public.

## CI

In CI, wrap the existing steps without changing their exit codes:

```bash
RUN=$(node tools/evidence.mjs new | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')
node tools/evidence.mjs check "$RUN" unit -- pnpm test
node tools/evidence.mjs export "$RUN" > evidence.json   # upload as an artifact
```

Set `STAGE_WEDGE_HOME` to a directory **outside the checkout**, for example `$RUNNER_TEMP/stage-wedge` on GitHub Actions, and upload only the export. Inside the checkout, run records would count as source changes; the helper refuses that unless the directory is git-ignored. Nothing in this setup needs Lite in CI.

## Retention and deletion

- **Delete one run:** remove `runs/<id>.json`. Its trace stays in `lite.db` until you delete that file.
- **Delete everything:** stop the collector, then `rm -rf "${STAGE_WEDGE_HOME:-$HOME/.local/share/stage-wedge}"`.
- **Lite has no expiry.** Delete the database when a body of work is finished, unless its evidence is still cited.

## After setup

Run these in the project. Each one must behave as described.

```bash
node tools/evidence.mjs new                                      # prints an id
node tools/evidence.mjs check <id> smoke -- <project test cmd>  # same exit code as the bare command
node tools/evidence.mjs export <id>                              # one verdict
```

With observation:

```bash
pnpm wedge:up     # in a second terminal; Ctrl-C there stops it. Then, here:
until curl -sf http://127.0.0.1:3037/api/public/health >/dev/null; do sleep 0.2; done
lsof -nP -iTCP:3037 -sTCP:LISTEN                                 # 127.0.0.1 only
node tools/evidence.mjs trace --capture-content -- pi -p "List the files here, then stop."
pnpm wedge:lite observations --limit 3                           # generations and tools of that run
node tools/evidence.mjs trace --disabled -- pi --version         # plain pi still works
# Ctrl-C the collector: it stops, and the data persists
node tools/evidence.mjs trace --capture-content -- pi --version  # refused: collector unavailable
```

Commit the helper, scripts, criteria, rubrics and fixtures. Never commit run records or `lite.db`.
