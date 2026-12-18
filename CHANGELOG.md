# Changelog

## 1.0.0

- Transcript parsing for plain "Name: words" text, WebVTT, SRT and JSON.
- Deterministic extraction of decisions, action items (owner + due hint),
  open questions and risks/blockers.
- Extractive summary that only quotes the transcript, speaker balance,
  topic terms and honesty warnings (unowned actions, no decision recorded,
  one speaker dominating).
- Secret redaction before anything is stored.
- Local JSON store with search, CLI, local web studio (127.0.0.1),
  and an MCP stdio server with six tools.
- Five meeting templates: standup, planning, retro, one-on-one, decision.
