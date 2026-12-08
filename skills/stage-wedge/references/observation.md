# Observation

Add only what the profile needs. A conventional project stops at test and CI output.

## Local collector: langfuse-lite

[langfuse-lite](https://github.com/langfuse/langfuse-lite) is a single process with one SQLite file. It accepts OTLP/HTTP **traces only**: `/v1/logs` and `/v1/metrics` answer 501, and gRPC is not served. It has no authentication, offers no API-compatibility guarantee, and is beta. It is right for local development and wrong for shared or production use.

For pnpm, add this to `pnpm-workspace.yaml` before installing:

```yaml
autoInstallPeers: false   # the Pi plugin lists Pi itself as a peer; Pi is already on PATH
allowBuilds:
  protobufjs: false       # optional postinstall, not needed
```

Both pins below are older than rack-mount's 7-day `minimumReleaseAge`.

```bash
pnpm add -D --save-exact langfuse-lite@0.1.1
pnpm add -D --save-exact @langfuse/pi-observability-plugin@0.1.2   # agent-assisted profile, Pi only
# npm: npm i -D -E <pkgs> --legacy-peer-deps
```

Then add these scripts:

```json
{
  "wedge:up": "TELEMETRY_ENABLED=false DO_NOT_TRACK=1 langfuse-lite serve --host 127.0.0.1 --port 3037 --db \"${STAGE_WEDGE_HOME:-$HOME/.local/share/stage-wedge}/lite.db\"",
  "wedge:lite": "langfuse-lite --db \"${STAGE_WEDGE_HOME:-$HOME/.local/share/stage-wedge}/lite.db\""
}
```

How they behave:

- **`wedge:up`** runs in the foreground; Ctrl-C or SIGTERM stops it. Data persists, and the viewer is at `http://127.0.0.1:3037`.
- **Health:** `curl -s http://127.0.0.1:3037/api/public/health`.
- **Inspecting:** `pnpm wedge:lite observations`, `… tree <traceId>`, `… sql "SELECT …"`, `… export --out run.html`.
- **Telemetry:** `TELEMETRY_ENABLED=false` turns off Lite's anonymous usage counts. Lite checks it before sending anything.
- **Binding:** `--host 127.0.0.1` is Lite's own default, written out so nobody changes it by accident.

Alternatives, when they are needed:

- **Self-hosted Langfuse:** a team, long retention, or authentication. `langfuse-lite push` copies local data there.
- **OpenTelemetry Collector:** the source emits logs or metrics, or OTLP/gRPC, or you need fan-out. Do not add one only for traces over HTTP.

## AI-enabled application: OpenTelemetry

Use the project's existing tracing. With cable-run's AI SDK setup, `registerTelemetry(new OpenTelemetry())` plus an OTLP/HTTP exporter is enough.

```bash
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://127.0.0.1:3037/api/public/otel/v1/traces
OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/protobuf
```

To tie a process to a run, launch it through the helper:

```bash
node tools/evidence.mjs check <run> <criterion> -- <command>
```

The command receives `TRACEPARENT` and `STAGE_WEDGE_RUN_ID`. A producer that honours `TRACEPARENT` joins the run's trace. Any other producer can put `stage_wedge.run.id` on its root span.

Disable input and output recording at trust boundaries; see cable-run's practices.

## Agent-assisted: Pi

The official plugin is loaded for one invocation by the helper, which applies the guards:

```bash
node tools/evidence.mjs trace --capture-content -- pi <args…>   # opt-in, prints a run id
node tools/evidence.mjs trace --disabled -- pi <args…>          # plain pi, nothing recorded
```

`trace` does the following:

- accepts only `http://127.0.0.1:<port>` (`STAGE_WEDGE_ENDPOINT`), and sets that endpoint over `~/.pi/agent/langfuse.json` and the plugin's Langfuse Cloud default;
- refuses to start Pi when the collector is down, and creates no run record in that case;
- requires `--capture-content`, because the plugin has no metadata-only mode;
- passes Pi's arguments, working directory, stdio, signals and exit code through untouched;
- emits a parent span with the measured duration, and ERROR on a nonzero exit;
- reads back the observation counts (generations, tools, errors, sessions) into the run record.

Pi's own spans nest under the run. A nested Pi joins only if it loads the plugin: `pi -e "$STAGE_WEDGE_PI_EXTENSION" …`.

What it records:

- session ID, turns, generations with model, tokens and estimated cost, tool calls with errors, and timing;
- continuation (`pi -c`) keeps the session ID.

The cost is Lite's price-table estimate, not billing.

Other harnesses, Claude Code, Codex CLI and Gemini CLI, have native OTel with different signals and defaults. See `harnesses.md`, and treat every row there as untested until you have captured a run.

## Privacy checklist

- [ ] The listener is loopback only: `lsof -nP -iTCP:3037 -sTCP:LISTEN` shows `127.0.0.1`.
- [ ] Telemetry is off in `wedge:up`.
- [ ] No `~/.pi/agent/langfuse.json` points at a hosted Langfuse; the helper overrides it either way.
- [ ] Content capture is agreed per session, and it covers fixture or cleared data only.
- [ ] The data directory is outside the repository, and its deletion is documented.
