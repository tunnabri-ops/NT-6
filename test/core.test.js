'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('../src/core');
const { DEMO } = require('../src/cli');
const { createServer } = require('../src/server');
const mcp = require('../src/mcp');

test('parses plain Name: turns with timestamps', () => {
  const turns = core.parseTranscript('[00:02] Maya: Hello there.\nTom: Hi Maya, ready when you are.');
  assert.equal(turns.length, 2);
  assert.equal(turns[0].speaker, 'Maya');
  assert.equal(turns[0].start, 2);
  assert.equal(turns[1].speaker, 'Tom');
});

test('continuation lines join the previous speaker', () => {
  const turns = core.parseTranscript('Maya: First part\nand the rest of the thought.');
  assert.equal(turns.length, 1);
  assert.match(turns[0].text, /rest of the thought/);
});

test('parses WebVTT with voice tags', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Maya>We decided to ship it.</v>\n\n00:00:05.000 --> 00:00:07.000\n<v Tom>I will write the notes by Friday.</v>\n';
  const turns = core.parseTranscript(vtt);
  assert.equal(turns.length, 2);
  assert.equal(turns[0].speaker, 'Maya');
  assert.equal(turns[1].start, 5);
});

test('parses SRT cues', () => {
  const srt = '1\n00:00:01,000 --> 00:00:03,000\nMaya: Hello everyone.\n\n2\n00:00:04,000 --> 00:00:06,000\nTom: Hello.\n';
  const turns = core.parseTranscript(srt);
  assert.deepEqual(turns.map((t) => t.speaker), ['Maya', 'Tom']);
});

test('parses JSON transcripts', () => {
  const turns = core.parseTranscript(JSON.stringify([{ speaker: 'Maya', text: 'Hello.', start: 3 }]));
  assert.equal(turns[0].start, 3);
});

test('secrets are redacted before storage', () => {
  const turns = core.parseTranscript('Maya: The key is sk-1234567890abcdefghij and password: hunter2 ok.');
  assert.doesNotMatch(turns[0].text, /sk-1234|hunter2/);
  assert.match(turns[0].text, /redacted/);
});

test('extracts decisions, actions with owners and due hints', () => {
  const report = core.analyseText(DEMO, { title: 'Demo' });
  assert.ok(report.decisions.length >= 2);
  const checklist = report.actions.find((a) => /checklist/.test(a.text));
  assert.equal(checklist.owner, 'Tom');
  assert.equal(checklist.due, 'Friday');
  const review = report.actions.find((a) => /webhook/.test(a.text) && /review/.test(a.text));
  assert.equal(review.owner, 'Priya');
  assert.equal(review.due, 'tomorrow');
});

test('extracts questions and risks', () => {
  const report = core.analyseText(DEMO);
  assert.ok(report.questions.some((q) => /mobile app/.test(q.text)));
  assert.ok(report.risks.some((r) => /blocked/.test(r.text)));
});

test('speaker balance shares add up to about 100', () => {
  const report = core.analyseText(DEMO);
  const total = report.speakers.reduce((sum, s) => sum + s.share, 0);
  assert.ok(Math.abs(total - 100) < 0.5, 'total was ' + total);
  assert.equal(report.speakers[0].speaker, 'Maya');
});

test('summary only quotes the transcript', () => {
  const report = core.analyseText(DEMO);
  assert.ok(report.summary.length > 0);
  for (const line of report.summary) assert.ok(DEMO.includes(line.text));
});

test('topics surface the meeting subject', () => {
  const report = core.analyseText(DEMO);
  assert.ok(report.topics.some((t) => t.term === 'checkout'));
});

test('warnings flag unowned actions and missing decisions', () => {
  const report = core.analyseText('Maya: Action: someone should update the docs.\nTom: Sounds good.');
  assert.ok(report.warnings.some((w) => /no clear owner/.test(w)));
  assert.ok(report.warnings.some((w) => /no explicit decision/.test(w)));
});

test('markdown report has checkboxes and sections', () => {
  const md = core.reportToMarkdown(core.analyseText(DEMO, { title: 'Sync' }));
  assert.match(md, /^# Sync/m);
  assert.match(md, /- \[ \] .*Tom, by Friday/);
  assert.match(md, /## Speaker balance/);
});

test('templates exist and validate', () => {
  assert.ok(core.TEMPLATES.standup.agenda.length >= 3);
  assert.throws(() => core.makeMeeting({ title: 'x', transcript: 'Maya: hi there everyone.', template: 'nope' }), /unknown template/);
});

test('empty transcript is rejected', () => {
  assert.throws(() => core.makeMeeting({ title: 'x', transcript: '   ' }), /at least one/);
});

test('store persists, searches and removes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt6-'));
  const file = path.join(dir, 'meetings.json');
  const store = new core.Store(file);
  const meeting = core.makeMeeting({ title: 'Checkout sync', transcript: DEMO });
  store.add(meeting);
  const reopened = new core.Store(file);
  assert.equal(reopened.list().length, 1);
  const results = core.searchMeetings(reopened.meetings, 'checkout webhook');
  assert.equal(results[0].id, meeting.id);
  assert.ok(results[0].snippet.length > 0);
  assert.equal(reopened.remove(meeting.id), true);
  assert.equal(new core.Store(file).list().length, 0);
});

test('search with only stopwords returns nothing', () => {
  const meeting = core.makeMeeting({ title: 'Sync', transcript: DEMO });
  assert.deepEqual(core.searchMeetings([meeting], 'the and of'), []);
});

test('clock formatting', () => {
  assert.equal(core.formatClock(65), '1:05');
  assert.equal(core.formatClock(3661), '1:01:01');
  assert.equal(core.parseTimestamp('00:01:30.500'), 90.5);
});

test('server API analyses, saves and searches', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt6-'));
  const server = createServer({ dataFile: path.join(dir, 'meetings.json') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;

  const analysed = await (await fetch(base + '/api/analyse', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Demo', transcript: DEMO }),
  })).json();
  assert.ok(analysed.report.decisions.length >= 2);
  assert.match(analysed.markdown, /Action items/);

  const saved = await (await fetch(base + '/api/meetings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Demo', transcript: DEMO }),
  })).json();
  assert.ok(saved.meeting.id);

  const found = await (await fetch(base + '/api/search?q=webhook')).json();
  assert.equal(found.results.length, 1);

  const home = await (await fetch(base + '/')).text();
  assert.match(home, /NT-6/);
});

test('mcp tools analyse and list', () => {
  const store = new core.Store(null);
  const result = mcp.callTool(store, 'analyse_transcript', { transcript: DEMO, title: 'Demo' });
  assert.ok(result.report.actions.length >= 2);
  const added = mcp.callTool(store, 'add_meeting', { title: 'Demo', transcript: DEMO });
  assert.equal(mcp.callTool(store, 'list_meetings').meetings.length, 1);
  assert.equal(mcp.callTool(store, 'get_meeting_report', { id: added.id }).report.title, 'Demo');
  assert.throws(() => mcp.callTool(store, 'nope'), /unknown tool/);
});
