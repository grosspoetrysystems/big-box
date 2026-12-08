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

Traced agent runs take the same flags: `evidence trace --capture-content --experiment … --condition … --hypothesis … -- pi …`.

`compare` holds these fixed unless both runs declare them with `--varies <field,…>`:

- **`inputs`:** hashes of every `--input` file.
- **`revision`:** commit plus a hash of uncommitted changes. Untracked files make the revision unreproducible, and the comparison is refused.
- **`runtime`**, **`platform`** and **`harness`**.

It also refuses when:

- the experiment ID or hypothesis differs;
- both runs have the same condition;
- `--varies` differs between the two runs;
- a criterion was judged on only one side.

The output gives one row per criterion, with no average.

Comparing two branches is `--varies revision`. Comparing two models is a condition with the same revision: record the model in the condition name or the hypothesis.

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
