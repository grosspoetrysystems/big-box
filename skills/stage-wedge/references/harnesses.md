# Harness compatibility

Status as of 2026-12-08, from upstream documentation. **Only Pi and a generic OTLP/HTTP producer have been tested.** Every other row is "documented, untested". Do not read it as support.

Lite ingests OTLP/HTTP **traces** only. A harness whose telemetry is mostly logs or metrics needs an OpenTelemetry Collector (file or Langfuse exporter) or a different backend before Stage Wedge can read it.

| Harness | Upstream telemetry | Signals | Configuration | Local export | Lands in Lite as-is? | Expected effort | Privacy notes | Tested |
|---|---|---|---|---|---|---|---|---|
| **Pi** | `@langfuse/pi-observability-plugin` (official) | Traces: turns, generations, tools, errors, usage, sessions | `LANGFUSE_*` env vars or `~/.pi/agent/langfuse.json`; loaded with `-e` | Yes (OTLP/HTTP via the Langfuse SDK) | **Yes** | Done (`evidence trace`) | Full prompt, response and tool content; no metadata-only mode. The config file defaults to Langfuse Cloud when `baseUrl` is unset, so `trace` always sets the endpoint. | **Verified** |
| Generic OTLP producer | any OTel SDK | Traces | `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://127.0.0.1:3037/api/public/otel/v1/traces` | Yes | **Yes** (HTTP JSON or protobuf) | None | Whatever the producer puts in attributes | **Verified** with a raw OTLP/HTTP JSON producer joining via `TRACEPARENT` (`evidence check`). No OTel SDK exporter tested. |
| Claude Code | Built-in OTel | Metrics and log events by default; traces in beta (`CLAUDE_CODE_ENHANCED_TELEMETRY_BETA=1`) | `CLAUDE_CODE_ENABLE_TELEMETRY=1`, `OTEL_{METRICS,LOGS,TRACES}_EXPORTER`, `OTEL_EXPORTER_OTLP_*` | Yes (grpc, http/json, http/protobuf) | Beta traces only; metrics and logs return 501 | Small for traces, if the beta span shape is usable; a Collector for the rest | Prompts, responses and tool details are redacted unless `OTEL_LOG_USER_PROMPTS`, `OTEL_LOG_ASSISTANT_RESPONSES`, `OTEL_LOG_TOOL_DETAILS` or `OTEL_LOG_TOOL_CONTENT` is set. Avoid `OTEL_LOG_RAW_API_BODIES`. | Untested |
| OpenAI Codex CLI | `[otel]` in `config.toml` | Log events (API requests, SSE, prompts, tool approvals and results); trace and metric support exists in `codex-rs/otel` | `exporter = "otlp-http"` or `"otlp-grpc"` with `endpoint`; `log_user_prompt` | Yes | No: the primary signal is logs | A Collector (logs → file or Langfuse), then correlation by the `conversation.id` attribute | `log_user_prompt = false` by default; tool results are still exported | Untested |
| Gemini CLI | Built-in OTel | Logs, metrics, traces | `.gemini/settings.json` `telemetry.*` or `GEMINI_TELEMETRY_*` | Yes (`target: "local"` is the default) | Traces only, and only with `otlpProtocol: "http"` (the default is gRPC to `:4317`) | Small for traces: set the HTTP protocol and endpoint | `logPrompts` defaults to **true**; set `GEMINI_TELEMETRY_LOG_PROMPTS=false`. Detailed trace attributes are opt-in. | Untested |

Sources: code.claude.com/docs/en/monitoring-usage; learn.chatgpt.com/docs/config-file/config-advanced and openai/codex PR #2103; google-gemini/gemini-cli `docs/cli/telemetry.md`.

Do not build any of these until a real workflow needs it. When one does, the first step is a one-off capture into a scratch `STAGE_WEDGE_HOME`, followed by `inspect`, before any code is written.
