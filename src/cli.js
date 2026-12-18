#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const core = require('./core');

const DATA_FILE = process.env.NT6_DATA || path.join(process.cwd(), '.nt6', 'meetings.json');

function usage() {
  console.log(`NT-6 — local-first meeting notes. No bot, no account, no network.

Usage:
  nt6 analyse <transcript.txt|.vtt|.srt> [--title "Weekly sync"] [--md]
  nt6 add <transcript file> [--title "..."] [--template standup|planning|retro|oneOnOne|decision]
  nt6 list
  nt6 show <id> [--md]
  nt6 search <words...>
  nt6 remove <id>
  nt6 templates
  nt6 demo
  nt6 serve [--port 4176]
  nt6 mcp

Data file: ${DATA_FILE} (override with NT6_DATA)`);
}

function flag(args, name) {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1];
}

function printReport(report, markdown) {
  if (markdown) {
    console.log(core.reportToMarkdown(report));
    return;
  }
  console.log(report.title + '  (' + report.date + ')');
  console.log(report.turnCount + ' turns, ' + report.wordCount + ' words' +
    (report.duration ? ', span ' + report.duration : ''));
  const block = (heading, rows, render) => {
    console.log('\n' + heading + ' (' + rows.length + ')');
    for (const row of rows) console.log('  ' + render(row));
  };
  block('Summary', report.summary, (s) => '- ' + s.text + ' — ' + s.speaker);
  block('Decisions', report.decisions, (d) => '- ' + d.text);
  block('Action items', report.actions, (a) =>
    '- [ ] ' + a.text + (a.owner ? ' (' + a.owner + (a.due ? ', by ' + a.due : '') + ')' : ''));
  block('Open questions', report.questions, (q) => '- ' + q.text);
  block('Risks', report.risks, (r) => '- ' + r.text);
  block('Speakers', report.speakers, (s) => '- ' + s.speaker + ': ' + s.share + '% of words');
  if (report.warnings.length) block('Worth a second look', report.warnings, (w) => '! ' + w);
}

function readTranscriptFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  const ext = path.extname(file).toLowerCase().replace('.', '');
  return { text, format: ['vtt', 'srt', 'json'].includes(ext) ? ext : 'auto' };
}

const DEMO = `[00:02] Maya: Morning everyone. The checkout redesign is the main topic today.
[00:20] Tom: The new checkout flow cut drop-off in the test group, and payments stayed stable.
[00:41] Priya: Are we confident the payment retry logic handles duplicate charges?
[01:05] Tom: We tested retries twice. The risk is the old webhook timing out under load.
[01:30] Maya: We decided to ship the new checkout to everyone next week.
[01:48] Maya: Tom, can you prepare the rollout checklist by Friday?
[02:10] Priya: I'll review the webhook timeout handling by tomorrow.
[02:32] Tom: Action: update the support macros for the new checkout screens.
[02:55] Maya: Agreed to keep the old checkout behind a flag for two weeks.
[03:15] Priya: What about the mobile app checkout parity?
[03:40] Maya: That is blocked on the app release train, so we revisit it after launch.`;

function main(argv) {
  const [command, ...args] = argv;
  const store = new core.Store(DATA_FILE);
  switch (command) {
    case 'analyse': {
      const file = args.find((a) => !a.startsWith('--'));
      if (!file) throw new Error('analyse needs a transcript file');
      const { text, format } = readTranscriptFile(file);
      const report = core.analyseText(text, {
        title: flag(args, '--title') || path.basename(file),
        format,
        template: flag(args, '--template') || undefined,
      });
      printReport(report, args.includes('--md'));
      break;
    }
    case 'add': {
      const file = args.find((a) => !a.startsWith('--'));
      if (!file) throw new Error('add needs a transcript file');
      const { text, format } = readTranscriptFile(file);
      const meeting = core.makeMeeting({
        title: flag(args, '--title') || path.basename(file),
        transcript: text,
        format,
        template: flag(args, '--template') || undefined,
      });
      store.add(meeting);
      console.log('Saved ' + meeting.id + ' — ' + meeting.title + ' (' + meeting.turns.length + ' turns)');
      break;
    }
    case 'list': {
      const rows = store.list();
      if (!rows.length) console.log('No meetings yet. Try: nt6 demo, then nt6 add <file>');
      for (const row of rows) {
        console.log(row.id + '  ' + row.date + '  ' + row.title + '  (' + row.turns + ' turns)');
      }
      break;
    }
    case 'show': {
      const meeting = store.get(args[0]);
      if (!meeting) throw new Error('no meeting with id ' + args[0]);
      printReport(core.analyseMeeting(meeting), args.includes('--md'));
      break;
    }
    case 'search': {
      const query = args.join(' ');
      const results = core.searchMeetings(store.meetings, query);
      if (!results.length) console.log('No matches for "' + query + '"');
      for (const result of results) {
        console.log(result.id + '  ' + result.date + '  ' + result.title + '  [' + result.matched.join(', ') + ']');
        if (result.snippet) console.log('    ' + result.snippet);
      }
      break;
    }
    case 'remove': {
      console.log(store.remove(args[0]) ? 'Removed ' + args[0] : 'No meeting with id ' + args[0]);
      break;
    }
    case 'templates': {
      for (const [key, template] of Object.entries(core.TEMPLATES)) {
        console.log(key + ' — ' + template.name);
        for (const item of template.agenda) console.log('  - ' + item);
      }
      break;
    }
    case 'demo': {
      printReport(core.analyseText(DEMO, { title: 'Checkout launch sync (demo)' }), args.includes('--md'));
      break;
    }
    case 'serve': {
      require('./server').start({ port: Number(flag(args, '--port') || 4176), dataFile: DATA_FILE });
      break;
    }
    case 'mcp': {
      require('./mcp').start({ dataFile: DATA_FILE });
      break;
    }
    default:
      usage();
      if (command && command !== 'help' && command !== '--help') process.exitCode = 1;
  }
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error('nt6: ' + error.message);
    process.exitCode = 1;
  }
}

module.exports = { DEMO };
