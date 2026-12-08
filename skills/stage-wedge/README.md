# Stage Wedge

Bootstrap a development feedback loop into a new or existing project: observe what ran, evaluate it against criteria written beforehand, compare alternatives without overclaiming, and keep evidence that a reviewer can recover.

Stage Wedge is the third substrate. Rack Mount builds the project, Cable Run wires its inference, and Stage Wedge shows what actually happened and whether it worked.

## What It Provides

- A project assessment and three profiles (conventional, AI-enabled, agent-assisted), so each project installs only what it needs
- `scripts/evidence.mjs`: one dependency-free helper the project copies and owns. It keeps run records, checks criteria by wrapping test commands, records human rubric assessments, compares runs only when their conditions match, and launches Pi traced sessions with privacy guards.
- Local [langfuse-lite](https://github.com/langfuse/langfuse-lite) setup (pinned, loopback, telemetry off), for projects that need traces
- OpenTelemetry wiring guidance, and a compatibility matrix for Claude Code, Codex CLI and Gemini CLI (documented, untested)
- Evaluation, experiment and evidence conventions that work with the project's existing test runner and CI

## What It Is Not

It is not a tracing backend, a dashboard, an agent framework, or a permanent application. After bootstrap, the project owns everything it received.

## Install

```bash
npx skills add grosspoetrysystems/big-box --skill stage-wedge
```
