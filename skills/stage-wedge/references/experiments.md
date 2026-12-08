# Experiments

An experiment compares conditions that differ in one declared way. Two runs that happen to exist are not an experiment.

## Recording

```bash
E=prompt-v2-$(date +%Y%m%d)
H="The v2 system prompt recovers the release code without inventing one"
node tools/evidence.mjs new --experiment $E --condition baseline    --hypothesis "$H" --input test/fixtures/recovery.json
node tools/evidence.mjs new --experiment $E --condition alternative --hypothesis "$H" --input test/fixtures/recovery.json
# then judge each run with the same criteria (check / assess), and:
node tools/evidence.mjs compare <baseline-id> <alternative-id>
```

Traced agent runs take the same flags. When the agent edits the tree and the checks judge what it produced, add `--mutates-source` to every condition:

```bash
node tools/evidence.mjs trace --capture-content --experiment $E --condition baseline --hypothesis "$H" \
  --input test/fixtures/recovery.json --mutates-source -- pi -p "…"
node tools/evidence.mjs check <id> recovery -- grep -q PILOT-42 answer.txt
```

`compare` holds these fixed unless both runs declare them with `--varies <field,…>`:

- **`inputs`:** hashes of every `--input` file.
- **`revision`:** commit plus hashes of uncommitted changes and of untracked files. Untracked files at the start make the revision unreproducible, and the comparison is refused.
- **`runtime`**, **`platform`** and **`harness`**.

It also refuses when:

- the experiment ID or hypothesis differs;
- both runs have the same condition;
- `--varies` differs between the two runs;
- a criterion was judged on only one side;
- **a criterion was judged by different methods:** a different command or working directory for deterministic checks, different rubric text for human assessments, or a check on one side and a human assessment on the other. Give every condition the same evaluation; let the condition, not the check, differ;
- **a check ran against different source than its run:** each `check` records the tree it ran against. It must equal the run's start revision. With `--mutates-source` it must equal the tree as the traced subject left it, so an edit made after the agent finished (a hand-fix before a re-check) is refused. `--mutates-source` must be declared on both runs or neither.

Every result says what kind of comparison it is:

| `comparison` | Meaning |
|---|---|
| `controlled` | Every control held or was declared to vary, inputs were declared, nothing was mutated |
| `qualified` | No mismatch was found, but `qualifications` lists what is not verified: no `--input` on either run (inputs unknown, not proven equal), or a declared `--mutates-source` (verdicts judge each run's output; only the start revision is the control). Manual `new` runs with `--mutates-source` cannot detect edits made after their subject finished, and say so. Report the qualification with the result. |
| `descriptive` | Only with `compare --descriptive`: a mismatch exists, listed in `problems`. The verdicts are side by side for reading, and are **not** evidence that the condition caused anything. Without the flag, `compare` refuses. |

The output gives one row per criterion, with its evaluation method and the revision each verdict was evaluated at (`evaluatedAt`), and no average.

Comparing two branches is `--varies revision`. Tests and fixtures inside the repository can change with it; pin them with `--input` to hold them fixed. Comparing two models is a condition with the same revision: record the model in the condition name or the hypothesis.

## Isolation

- Run each condition in a disposable directory or a fresh worktree, with a clean checkout per condition.
- Never point an experiment at a remote, a messaging system, real infrastructure or anything paid. Replace them with fixtures.
- Conditions with consequential side effects are not experiments. Redesign them.

## How much to claim

| Runs per condition | You may say |
|---|---|
| 1 | "In this demonstration, baseline failed X and alternative passed X." |
| ≥ 5, alternating order | "Alternative passed X in 5/5 against 1/5." State the remaining confounders. |
| Never | "Alternative is better overall." There is no overall. |

Time and cost are descriptive. They become criteria only when the hypothesis names them.

## Lite's own experiment features

Lite stores SDK experiment runs (datasets, `langfuse-lite runs` and `compare`). Note two things before using them:

- `langfuse-lite runs` shows **average scores per run**. Read the per-item and per-criterion values, and ignore the average column.
- `langfuse-lite compare` lines runs up item by item, but **does not check** that inputs, revision or runtime match. Record each condition with `evidence new` as well, and gate any claim on `evidence compare`.

SDK experiments need a pinned Langfuse SDK (JS or Python) as an extra dev dependency, older than the 7-day release-age policy. Add it only when dataset-driven runs across many items are the point.
