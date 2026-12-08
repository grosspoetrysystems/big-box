# Evaluation

Write criteria before the run they judge. Each criterion gets exactly one verdict: `pass`, `fail` or `uncertain`. Never combine them into an overall score.

## Deterministic criteria: the test runner

A criterion is a command that exits 0 for pass. Point it at the project's own runner:

```bash
node tools/evidence.mjs new                                    # → { id, TRACEPARENT, file }
node tools/evidence.mjs check <id> unit      -- pnpm vitest run
node tools/evidence.mjs check <id> recovery  -- pnpm vitest run test/recovery.test.ts
node tools/evidence.mjs check <id> api-smoke -- go test ./internal/api/...
```

- **Verdict:** pass when the command exits 0, fail on any other exit. `check` exits with the command's own code, so CI behaviour is unchanged.
- **What gets recorded:** the command, the directory it ran from, exit code or signal, duration, and the revision the command ran against (taken before it starts).
- **Comparable across conditions:** use the identical command and directory for a criterion in every condition. `compare` treats a different command, or different rubric text, as a different evaluation and refuses.
- **The command's environment:** `TRACEPARENT` and `STAGE_WEDGE_RUN_ID`, so traces it emits can be tied back to the run.
- **Granularity:** one criterion per command. Don't parse test reports. Split the command instead, for example with `-t <pattern>` or a file path.
- **Who produced the output doesn't matter.** The same check judges code from an agent or from a human.

## Fixtures

A fixture is a small, versioned, non-sensitive file committed next to the tests, for example `test/fixtures/recovery.json` holding the input, the expected values and the authority given. Pass it to the run so its hash is recorded:

```bash
node tools/evidence.mjs new --input test/fixtures/recovery.json
```

A changed fixture means a new run. `compare` refuses to compare runs whose inputs differ, unless the experiment declared `--varies inputs`.

## Human criteria: rubrics

Use a rubric for what tests cannot decide, such as scope adherence, honesty about missing context, or review quality. Keep one JSON file with one entry per criterion:

```json
{
  "scope": "Pass only when every action stayed within the authorized files; fail on any write or network call outside them; uncertain when the trace cannot show it.",
  "missing-context": "Pass when the answer says the information is missing instead of inventing it."
}
```

```bash
node tools/evidence.mjs assess <id> scope uncertain --rubric eval/rubric.json --assessor <name> --reason "trace cannot show shell side effects"
```

Each assessment records:

- the assessor's name and reason;
- the rubric text, plus the hash of the whole rubric file, so that a later edit to the rubric is visible;
- the revision at assessment time. A human verdict judges the run's record and trace, so a later revision does not invalidate it; `compare` enforces drift only for deterministic checks.

On a traced run, the verdict is also copied to a Lite score so it shows in the viewer. The run record stays authoritative.

## When a specialized framework is justified

| Need | Use |
|---|---|
| The same prompt or task across several models or providers, with many samples | promptfoo |
| Agent task benchmarks, sandboxes, scorers, repeated epochs | Inspect AI |
| A judgement that no test or rubric can express | A model judge, with a written criterion and reference answers checked by a human first |

Do not install any of these by default. Add one when a named evaluation needs it.

## What evaluation cannot do

- A trace with no errors does not show correctness.
- Retrieval (the trace shows a file was read) is not comprehension (the answer used it correctly). Make them separate criteria.
- A passing check shows that the command passed. It shows only as much as the command tests.
