# Assessing a project

Map what exists before proposing anything. The goal is the smallest setup that answers the questions this project actually has.

## Inventory (read-only)

| Look at | Why |
|---|---|
| Test runner and its commands (`package.json` scripts, `Makefile`, `go test`, `pytest.ini`, `Taskfile.yml`) | These become the deterministic checks. Each criterion maps to one command. |
| CI workflows (`.github/workflows/`) and the artifacts they keep | Results already recorded, plus the place to attach run IDs |
| Inference code and its telemetry (`@ai-sdk/otel`, `registerTelemetry`, `otel` packages, `OTEL_*` env, existing collectors) | Reuse the existing tracing. Point it at local Lite during development instead of adding a second tracer. |
| Agent harnesses in use (`.pi/`, `AGENTS.md`, `CLAUDE.md`, `.codex/`, `.gemini/`) | Which sessions could be observed, and which ones `references/harnesses.md` actually supports |
| Existing evidence: ADRs, gate or vetting records, PR templates, experiment notes | Where verdicts and run IDs should be cited, so you don't invent a parallel record |
| Data sensitivity: customer data, credentials, private organizational material in prompts | Decides whether content capture is acceptable at all |

## Questions for the user

Ask these together, in one round:

1. Which decisions does this project make repeatedly without good evidence? For example: did a refactor change behaviour, did a prompt change regress, which agent setup recovers context better.
2. Which outcomes count as success? Phrase them as 2–5 criteria.
3. Is capturing full agent prompts and tool output locally acceptable, and for which sessions?

## Choosing a profile

| Signal | Profile |
|---|---|
| No model calls, no agent workflow worth observing | **Conventional**: criteria, rubrics, CI convention; the helper only if existing records don't suffice |
| The product calls models or tools | **AI-enabled**: also OTel from the existing inference layer into local Lite during development |
| Development is done by coding agents and their behaviour is in question | **Agent-assisted**: also Lite plus the Pi plugin for opt-in traced sessions |

Profiles stack: an AI product built by agents can take both additions. When unsure, start with Conventional and add observation once a question needs it.

## Retrofit rules

- Reuse the test runner. A criterion is a command that exits 0 for pass.
- Reuse any collector already in place. If the project exports OTLP/HTTP traces, point the exporter at Lite locally. Don't add a second SDK.
- Respect existing records. Gate reports, ADRs and PR templates cite `stage-wedge:<run-id>` and stay authoritative. The run record never replaces them.
- Never make tracing mandatory for ordinary development. The untraced path must stay the default.
- Leave product code alone unless the user asks for instrumentation in it.
