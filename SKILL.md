---
name: nt-6
description: Local-first meeting notes. Use when the user has a meeting transcript (plain text, WebVTT, SRT or JSON) and wants decisions, action items with owners, open questions, risks, speaker balance or a Markdown summary without sending the transcript to a cloud service.
---

# NT-6 — local-first meeting notes

NT-6 turns a transcript into a structured report, entirely offline.
Extraction is deterministic cue matching; the summary only quotes the
transcript, so nothing in a report was invented.

## Run it

```bash
node src/cli.js analyse <transcript.txt|.vtt|.srt> [--title "..."] [--md]
node src/cli.js add <transcript file> --title "..." [--template standup]
node src/cli.js list
node src/cli.js show <id> --md
node src/cli.js search <words...>
node src/cli.js templates
node src/cli.js serve [--port 4176]   # local studio on 127.0.0.1
node src/cli.js mcp                   # MCP stdio server
```

Or use the MCP tools directly: `analyse_transcript`, `list_meetings`,
`get_meeting_report`, `search_meetings`, `add_meeting`,
`list_templates`.

## Guidance

- Report action items with their owner and due hint exactly as
  extracted. If an item has no owner, say so — do not guess one.
- Surface the warnings (unowned actions, no decision recorded, one
  speaker dominating) instead of smoothing them over.
- Secrets in transcripts are redacted before storage; never try to
  recover or repeat a redacted value.
- NT-6 does not record or transcribe audio. If the user has only a
  recording, they need a transcript first.
