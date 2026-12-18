# NT-6

**Local-first meeting notes. Paste a transcript, get the decisions and
action items out — no bot joins your call, no account, no network.**

Meeting-note tools usually want a bot in the room and your conversation
on someone else's server. NT-6 takes the other route: you bring a
transcript (from whatever recorder you already trust, or typed notes),
and everything happens on your machine, deterministically. The same
transcript always produces the same report, and the summary only ever
quotes what was actually said.

## What it does

- **Parses** plain `Name: words` text (optional `[mm:ss]` stamps),
  WebVTT, SRT and JSON transcripts.
- **Extracts** decisions, action items with owner and due hint
  ("Tom, can you … by Friday?" → owner Tom, due Friday), open
  questions, and risks/blockers.
- **Summarises** extractively: the sentences carrying most of the
  meeting's vocabulary, in spoken order, each attributed.
- **Speaker balance**: share of words, turns, questions asked — plus a
  warning when one person spoke more than 70% of the words.
- **Honesty warnings**: action items with no clear owner, meetings
  with no explicit decision recorded.
- **Secret redaction** before storage: API keys, tokens, passwords
  and card-shaped numbers are stripped from transcripts on the way in.
- **Search** across saved meetings with ranked snippets.
- **Five templates** (standup, planning, retro, one-on-one, decision)
  with agendas you can attach to a meeting.
- **Markdown export** with `- [ ]` action checkboxes, ready to paste
  into your tracker or wiki.

## Quick start

Requires Node.js 18+. No dependencies to install.

```bash
git clone https://github.com/tunnabri-ops/NT-6.git
cd NT-6

node src/cli.js demo                     # see a full report immediately
node src/cli.js analyse examples/transcript.txt --md
node src/cli.js add examples/transcript.txt --title "Checkout sync"
node src/cli.js list
node src/cli.js search webhook
node src/cli.js serve                    # studio at http://127.0.0.1:4176
```

Saved meetings live in `.nt6/meetings.json` (override with the
`NT6_DATA` environment variable). Writes are atomic; delete the file
and everything is gone. That is the whole database story.

## Web studio

`node src/cli.js serve` opens a local studio on `127.0.0.1` only:
paste a transcript, analyse it, save it, search past meetings, copy
the Markdown report. Nothing is sent anywhere.

## MCP server

For AI agents that should work with your notes without a cloud copy:

```bash
node src/cli.js mcp
```

Tools: `analyse_transcript`, `list_meetings`, `get_meeting_report`,
`search_meetings`, `add_meeting`, `list_templates`. See `SKILL.md`
for agent guidance.

## How extraction works (and its limits)

NT-6 is deliberately not an AI summariser:

- Decisions, actions, questions and risks are found with transparent
  cue patterns ("we decided", "I'll … by tomorrow", "blocked on").
  Unusual phrasing will be missed; the report shows exactly what
  matched so you can judge it.
- Owners are resolved only when a speaker is named or says "I will".
  Anything else is flagged as unowned instead of guessed.
- The summary quotes sentences verbatim. It will never invent a
  decision nobody made — and it will also never rephrase one.
- There is no recording, transcription, calendar sync, sharing or
  multi-user support. Bring your own transcript; keep your own file.

If you want model-written prose, pipe the Markdown report into the
model of your choice. NT-6's job is the trustworthy local record
underneath.

## Tests

```bash
node --test
```

20 tests cover parsing (text/VTT/SRT/JSON), redaction, extraction,
speaker balance, the store, the HTTP API and the MCP tools.

## Inspired by

The local-first, bot-free direction of
[fastrepl/anarlog](https://github.com/fastrepl/anarlog). NT-6 is an
original, much smaller implementation written from scratch: no code,
assets or text were copied.

## License

MIT
