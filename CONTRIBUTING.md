# Contributing

Thanks for looking. NT-6 is intentionally small and dependency-free.

- Run the tests with `node --test` (Node 18+). Add a test for any
  behaviour change.
- Keep extraction deterministic and offline: no network calls, no
  model downloads, no new runtime dependencies.
- The summary must only quote the transcript. If a feature would
  invent content, it does not belong here.
- Match the existing style: plain CommonJS, small functions, comments
  that explain why rather than what.
