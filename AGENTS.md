# AGENTS.md

NT-6 is a local-first meeting-notes tool. Zero dependencies, Node 18+.

- Core logic lives in `src/core.js` and must stay deterministic and
  offline. `src/cli.js`, `src/server.js` and `src/mcp.js` are thin
  shells over it.
- Run `node --test` before and after changes.
- Never add network calls, telemetry, or a hosted component. The
  studio binds to 127.0.0.1 only.
- Secrets are redacted in `parseTranscript` before storage; keep it
  that way for every new input path.
- The summary quotes the transcript only. Do not add generative text.
