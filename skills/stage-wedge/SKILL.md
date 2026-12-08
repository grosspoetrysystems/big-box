---
name: stage-wedge
description: >
  Use when the user wants to set up or retrofit a project's development
  feedback loop: observability, evaluation, experiments, and evidence.
  "set up observability", "trace our agent sessions", "add evals",
  "how do we know this change helped", "compare these two approaches",
  "make our development evidence reviewable", "what did the agent
  actually do".
metadata:
  version: "1.0"
  author: Gross Poetry Systems
license: MIT
---

# Stage Wedge

The development evidence substrate. Rack-mount builds the project, cable-run wires its inference, and stage-wedge sets up the loop that shows what actually ran and whether it worked.

## When to use
- New project: set up its feedback loop from the start
- Retrofitting an existing project, or its agent-assisted workflow, with observability, evaluation, or experiment conventions
- Deciding how to judge a change, or compare alternatives, before arguing about the result

## When NOT to use
- The existing test suite already settles the question: run it and report
- Production monitoring, dashboards, or multi-user tracing: use a real backend (self-hosted Langfuse, or an OpenTelemetry Collector with a vendor)
- Sessions holding private data that nobody has cleared for capture

## The contracts

Stage Wedge sets up four contracts. Each has a default and named alternatives. The contracts are stable; the tools are swappable.

| Contract | Question | Default | Swap when |
|----------|----------|---------|-----------|
| **Observation** | What happened? | Existing test and CI output. Add OpenTelemetry traces into [langfuse-lite](https://github.com/langfuse/langfuse-lite) on loopback only when there are model calls or agents to see | Self-hosted Langfuse (team or long-term storage); OTel Collector (logs or metrics, gRPC, fan-out) |
| **Evaluation** | Did it meet the expectation? | The project's test runner, one command per criterion, plus a human rubric for what tests cannot decide | Inspect AI or promptfoo, when repeated sampling across models or prompts is the point. A model judge only with written criteria and reference answers. |
| **Experimentation** | Did the change help? | Baseline vs alternative on versioned inputs; the comparison refuses anything uncontrolled | A larger harness once n > 1 per condition with randomized order is needed |
| **Evidence** | Why believe it? | A JSON record per run outside the repo, holding commit, diff hash, trace ID, input hashes and verdicts; cite the run ID | The issue tracker or review system storing the same references |

**A trace shows that something ran. It does not show that the result is right.** Only an evaluation against a criterion written down in advance can show that.

## Profiles (recommended, not required)

Assess the project first. A profile is a starting point, not a preset. Install only what the profile needs. Details are in `references/assess.md`.

| Profile | Adds | Never adds |
|---------|------|-----------|
| Conventional | Criteria and rubrics, CI artifact convention; `tools/evidence.mjs` only when step 3 calls for it | Lite, Pi, OTel, any AI dependency |
| AI-enabled application | + OTel tracing through the project's existing inference layer into local Lite, plus model regression fixtures | Harness plugins |
| Agent-assisted development | + Lite and the Pi plugin for opt-in traced sessions, with run-to-commit correlation | Global instrumentation, or tracing by default |

## Instructions

1. **Assess.** Read `references/assess.md` and map what exists: the test runner and CI, inference code and its telemetry, the agent harnesses in use, and existing experiment or review records. Choose a profile.
2. **Agree the criteria first.** With the user, write the 2–5 outcomes that matter as criteria, and a rubric for any the tests cannot decide (`references/evaluation.md`).
3. **Install the helper when it earns its place.** It is optional. Skip it when the project's tests and its existing records (CI results, PR reviews, gate reports) already answer its questions. Install it when the project needs per-criterion verdicts tied to a revision, human assessments against a rubric, comparisons that refuse uncontrolled pairs, or guarded agent tracing. To install, copy `scripts/evidence.mjs` to `tools/evidence.mjs` and add `"evidence": "node tools/evidence.mjs"`. It requires **Node 22 or newer** wherever it runs (developer machines, CI), and refuses older versions; the project itself need not be JavaScript, and nothing else is installed. Where Node 22 is not available, don't install it, and don't describe comparisons as controlled. The project owns the copy from here: edit it freely.
4. **Add observation, only for its profile.** Follow `references/observation.md` for local Lite (pinned, loopback, telemetry off), OTel configuration, and Pi tracing. For other harnesses, check `references/harnesses.md` before promising anything.
5. **Experiments.** Follow `references/experiments.md` for declared conditions, `--varies`, and what one run per condition can and cannot show.
6. **Retrofit rules.** Merge with what exists. Reuse the test runner, CI, and any existing collector or tracing; never create a second convention. Leave product code alone unless the user asks for instrumentation in it.
7. **Verify.** Run the checks in `references/evidence.md` ("After setup"). Then commit the helper, scripts, criteria, rubrics and fixtures. Run records, traces and databases stay outside Git.

## Rules
1. Deterministic checks first, then a human rubric. Never a single overall score: `langfuse-lite runs` shows averages, so read each criterion separately.
2. Lower cost or time is not "better" unless the hypothesis names it.
3. A comparison changes only the declared condition, with the same evaluation on every side. `evidence compare` refuses anything else, and reports `qualified` when inputs are undeclared or the subject edited the tree. One run per condition is a demonstration.
4. Cite references, not copies. Transcripts stay where they were produced.
5. Record `uncertain` when the evidence cannot decide, and say what is missing.
6. Never replay consequential actions. Experiments run in disposable directories or worktrees, never against remotes, messaging, infrastructure, or anything paid.

## Privacy
- **Loopback only.** Lite has no authentication. The helper accepts only `http://127.0.0.1:<port>`.
- **No hosted fallback.** The Pi plugin defaults to Langfuse Cloud when unconfigured. `evidence trace` forces the local endpoint, and refuses to start when the collector is down.
- **Explicit content capture.** Tracing records full prompts and tool I/O, so it needs `--capture-content`. Nothing is captured by default or globally.
- **The model provider is not made private.** A local trace does not make the provider local.

## Removal
Delete `tools/evidence.mjs`, the added scripts and dev dependencies, and the data directory (`~/.local/share/stage-wedge` by default). No global state remains.

## Companion skills

Project substrate: [rack-mount-ts](https://github.com/grosspoetrysystems/big-box/tree/main/skills/rack-mount-ts), [rack-mount-go](https://github.com/grosspoetrysystems/big-box/tree/main/skills/rack-mount-go).
Inference layer: [cable-run-ts](https://github.com/grosspoetrysystems/big-box/tree/main/skills/cable-run-ts), [cable-run-go](https://github.com/grosspoetrysystems/big-box/tree/main/skills/cable-run-go). Their "OpenTelemetry first" tracing feeds stage-wedge's Observation contract.
