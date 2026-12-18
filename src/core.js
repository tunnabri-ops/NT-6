'use strict';
/**
 * NT-6 core: local-first meeting notes.
 *
 * Everything here is deterministic and offline. A transcript goes in,
 * a structured report comes out: decisions, action items with owners
 * and due hints, open questions, risks, speaker balance and an
 * extractive summary. No model, no network, no account.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

/* ------------------------------------------------------------------ */
/* Redaction                                                           */
/* ------------------------------------------------------------------ */

const SECRET_PATTERNS = [
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[redacted-key]'],
  [/\bghp_[A-Za-z0-9]{20,}\b/g, '[redacted-token]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted-token]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[redacted-key]'],
  [/\bBearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [redacted]'],
  [/\b(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*\S+/gi, '$1: [redacted]'],
  [/\b\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{4}\b/g, '[redacted-card]'],
];

function redactSecrets(text) {
  let out = String(text == null ? '' : text);
  for (const [pattern, replacement] of SECRET_PATTERNS) out = out.replace(pattern, replacement);
  return out;
}

/* ------------------------------------------------------------------ */
/* Transcript parsing                                                  */
/* ------------------------------------------------------------------ */

function parseTimestamp(value) {
  const m = String(value).trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/);
  if (!m) return null;
  const hours = Number(m[1] || 0);
  const minutes = Number(m[2]);
  const seconds = Number(m[3]);
  const millis = Number((m[4] || '0').padEnd(3, '0'));
  return ((hours * 60 + minutes) * 60 + seconds) + millis / 1000;
}

function formatClock(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '';
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return (h ? h + ':' : '') + mm + ':' + String(s).padStart(2, '0');
}

function cleanCueText(text) {
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeaker(text) {
  const m = text.match(/^([A-Z][\w .'-]{0,40}?):\s+(.+)$/);
  if (m && m[1].split(/\s+/).length <= 4) return { speaker: m[1].trim(), text: m[2].trim() };
  const v = text.match(/^<v\s+([^>]+)>(.*)$/i);
  if (v) return { speaker: v[1].trim(), text: cleanCueText(v[2]) };
  return { speaker: 'Unknown', text: text.trim() };
}

function parseCues(text) {
  const blocks = text.replace(/\r\n/g, '\n').split(/\n\s*\n/);
  const turns = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const timingIndex = lines.findIndex((l) => l.includes('-->'));
    if (timingIndex === -1) continue;
    const start = parseTimestamp(lines[timingIndex].split('-->')[0]);
    const body = lines.slice(timingIndex + 1).join(' ');
    if (!body) continue;
    const voice = body.match(/<v\s+([^>]+)>([\s\S]*)/i);
    if (voice) {
      turns.push({ speaker: voice[1].trim(), text: cleanCueText(voice[2]), start });
    } else {
      const split = splitSpeaker(cleanCueText(body));
      turns.push({ speaker: split.speaker, text: split.text, start });
    }
  }
  return turns;
}

function parsePlain(text) {
  const turns = [];
  for (const rawLine of String(text).replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    let start = null;
    let rest = line;
    const stamp = line.match(/^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s+(.+)$/);
    if (stamp) {
      start = parseTimestamp(stamp[1].split(':').length === 2 ? '0:' + stamp[1] : stamp[1]);
      rest = stamp[2];
    }
    const split = splitSpeaker(rest);
    const last = turns[turns.length - 1];
    if (split.speaker === 'Unknown' && last && start == null) {
      last.text += ' ' + split.text;
    } else {
      turns.push({ speaker: split.speaker, text: split.text, start });
    }
  }
  return turns;
}

function detectFormat(text) {
  const trimmed = String(text).trim();
  if (/^WEBVTT/i.test(trimmed) || trimmed.includes('-->')) {
    return /^WEBVTT/i.test(trimmed) ? 'vtt' : 'srt';
  }
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed) || Array.isArray(parsed.turns)) return 'json';
    } catch { /* fall through */ }
  }
  return 'text';
}

/**
 * Parse a transcript into turns: [{ speaker, text, start }].
 * Accepts WebVTT, SRT, JSON (array or {turns:[...]}) and plain
 * "Name: words" text with optional [mm:ss] stamps.
 */
function parseTranscript(input, format) {
  const text = redactSecrets(String(input == null ? '' : input));
  const kind = format && format !== 'auto' ? format : detectFormat(text);
  let turns = [];
  if (kind === 'vtt' || kind === 'srt') {
    turns = parseCues(text);
  } else if (kind === 'json') {
    const parsed = JSON.parse(text);
    const rows = Array.isArray(parsed) ? parsed : parsed.turns;
    turns = rows.map((row) => ({
      speaker: String(row.speaker || row.name || 'Unknown'),
      text: redactSecrets(String(row.text || row.content || '')).trim(),
      start: typeof row.start === 'number' ? row.start : parseTimestamp(row.start || ''),
    })).filter((t) => t.text);
  } else {
    turns = parsePlain(text);
  }
  return turns.filter((t) => t.text);
}

/* ------------------------------------------------------------------ */
/* Extraction                                                          */
/* ------------------------------------------------------------------ */

const DECISION_CUES = [
  /\bwe (?:have )?decided\b/i, /\bdecision[:\s]/i, /\bagreed (?:to|that|on)\b/i,
  /\bwe(?:'ll| will) go with\b/i, /\blet'?s go with\b/i, /\bfinal call\b/i,
  /\bapproved\b/i, /\bsigned off\b/i, /\bwe(?:'re| are) shipping\b/i,
];
const ACTION_CUES = [
  /\baction(?: item)?[:\s]/i, /\btodo[:\s]/i, /\bto-do[:\s]/i,
  /\bI(?:'ll| will)\b/i, /\bI can take\b/i, /\bcan you\b/i, /\bcould you\b/i,
  /\bplease (?:send|check|review|prepare|update|fix|write|share|book|follow up)\b/i,
  /\bneeds? to (?:be|get)\b/i, /\bfollow up\b/i,
];
const RISK_CUES = [
  /\brisk\b/i, /\bblocked\b/i, /\bblocker\b/i, /\bconcern(?:ed)?\b/i,
  /\bmight slip\b/i, /\bdelay(?:ed)?\b/i, /\bworried\b/i, /\bdepends on\b/i,
];
const DUE_PATTERN = /\bby\s+(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|eod|eow|next week|end of (?:day|week|month)|\d{4}-\d{2}-\d{2})\b/i;

function sentencesOf(text) {
  return String(text)
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
}

function ownerOf(sentence, speaker, speakers) {
  const named = sentence.match(/^([A-Z][a-z]+)(?:,| to| will| should| needs?)\b/);
  if (named && speakers.some((s) => s.toLowerCase().startsWith(named[1].toLowerCase()))) {
    return speakers.find((s) => s.toLowerCase().startsWith(named[1].toLowerCase()));
  }
  const ask = sentence.match(/\b([A-Z][a-z]+),?\s+(?:can|could|will) you\b/);
  if (ask && speakers.some((s) => s.toLowerCase().startsWith(ask[1].toLowerCase()))) {
    return speakers.find((s) => s.toLowerCase().startsWith(ask[1].toLowerCase()));
  }
  if (/\bI(?:'ll| will| can)\b/.test(sentence)) return speaker;
  return null;
}

function extractItems(turns) {
  const speakers = [...new Set(turns.map((t) => t.speaker))].filter((s) => s !== 'Unknown');
  const decisions = [];
  const actions = [];
  const questions = [];
  const risks = [];
  const seen = new Set();
  const push = (list, item) => {
    const key = list.length + ':' + item.text.toLowerCase();
    const dedupe = item.text.toLowerCase().replace(/[^a-z0-9 ]/g, '');
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    void key;
    list.push(item);
  };
  for (const turn of turns) {
    for (const sentence of sentencesOf(turn.text)) {
      const base = { text: sentence, speaker: turn.speaker, at: turn.start == null ? null : formatClock(turn.start) };
      if (DECISION_CUES.some((p) => p.test(sentence))) push(decisions, { ...base });
      else if (ACTION_CUES.some((p) => p.test(sentence))) {
        const due = sentence.match(DUE_PATTERN);
        push(actions, { ...base, owner: ownerOf(sentence, turn.speaker, speakers), due: due ? due[1] : null });
      }
      if (sentence.includes('?')) push(questions, { ...base });
      if (RISK_CUES.some((p) => p.test(sentence))) push(risks, { ...base });
    }
  }
  return { decisions, actions, questions, risks };
}

/* ------------------------------------------------------------------ */
/* Speaker balance, topics, summary                                    */
/* ------------------------------------------------------------------ */

const STOPWORDS = new Set(('the a an and or but if then else of to in on for with at by from as is are was were be been ' +
  'it its this that these those i you he she we they me him her us them my your his our their what which who whom ' +
  'when where why how all any both each few more most other some such no nor not only own same so than too very ' +
  'can will just should now do does did done have has had having would could shall may might must let get got ' +
  'one two also into over under again once here there about up out off down ok okay yeah yes right well like think ' +
  'going go know want need really thing things lot bit way make sure').split(/\s+/));

function wordsOf(text) {
  return String(text).toLowerCase().match(/[a-z][a-z'-]{1,}/g) || [];
}

function speakerStats(turns) {
  const byName = new Map();
  let totalWords = 0;
  for (const turn of turns) {
    const words = wordsOf(turn.text).length;
    totalWords += words;
    const row = byName.get(turn.speaker) || {
      speaker: turn.speaker, turns: 0, words: 0, questions: 0, longestTurnWords: 0,
    };
    row.turns += 1;
    row.words += words;
    row.questions += (turn.text.match(/\?/g) || []).length;
    row.longestTurnWords = Math.max(row.longestTurnWords, words);
    byName.set(turn.speaker, row);
  }
  return [...byName.values()]
    .map((row) => ({
      ...row,
      share: totalWords ? Math.round((row.words / totalWords) * 1000) / 10 : 0,
      avgTurnWords: row.turns ? Math.round(row.words / row.turns) : 0,
    }))
    .sort((a, b) => b.words - a.words);
}

function topTopics(turns, limit = 10) {
  const counts = new Map();
  for (const turn of turns) {
    for (const word of wordsOf(turn.text)) {
      if (STOPWORDS.has(word) || word.length < 3) continue;
      counts.set(word, (counts.get(word) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([term, count]) => ({ term, count }));
}

/**
 * Extractive summary: score every sentence by how much of the
 * meeting's vocabulary it carries, keep the best few in spoken order.
 * Quotes only — nothing is invented.
 */
function summarise(turns, maxSentences = 5) {
  const freq = new Map();
  for (const turn of turns) {
    for (const word of wordsOf(turn.text)) {
      if (!STOPWORDS.has(word)) freq.set(word, (freq.get(word) || 0) + 1);
    }
  }
  const candidates = [];
  turns.forEach((turn, turnIndex) => {
    for (const sentence of sentencesOf(turn.text)) {
      const words = wordsOf(sentence).filter((w) => !STOPWORDS.has(w));
      if (words.length < 4) continue;
      const score = words.reduce((sum, w) => sum + Math.log1p(freq.get(w) || 0), 0) / Math.sqrt(words.length);
      candidates.push({ text: sentence, speaker: turn.speaker, at: turn.start, order: turnIndex, score });
    }
  });
  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSentences)
    .sort((a, b) => a.order - b.order)
    .map(({ text, speaker, at }) => ({ text, speaker, at: at == null ? null : formatClock(at) }));
}

/* ------------------------------------------------------------------ */
/* Meeting record + report                                             */
/* ------------------------------------------------------------------ */

const TEMPLATES = {
  standup: {
    name: 'Daily standup',
    agenda: ['What changed since yesterday?', 'What is next today?', 'Anything blocked?'],
    prompts: ['Keep updates under two minutes.', 'Name blockers with an owner.'],
  },
  planning: {
    name: 'Planning',
    agenda: ['Goal for this cycle', 'Scope in / scope out', 'Owners and dates', 'Risks'],
    prompts: ['Write the decision down before moving on.', 'Every action needs an owner and a date.'],
  },
  retro: {
    name: 'Retrospective',
    agenda: ['What went well?', 'What hurt?', 'One change to try next'],
    prompts: ['Blameless: talk about the system, not people.', 'Leave with at most three actions.'],
  },
  oneOnOne: {
    name: 'One on one',
    agenda: ['How are you, really?', 'Wins since last time', 'Where do you need help?', 'Growth topic'],
    prompts: ['The report sets most of the agenda.', 'Agree follow-ups before closing.'],
  },
  decision: {
    name: 'Decision meeting',
    agenda: ['The decision to make', 'Options and trade-offs', 'Decision and owner', 'How we will revisit it'],
    prompts: ['Name the decider up front.', 'Record dissent, then commit.'],
  },
};

function validateMeeting(meeting) {
  const problems = [];
  if (!meeting || typeof meeting !== 'object') return ['meeting must be an object'];
  if (!String(meeting.title || '').trim()) problems.push('title is required');
  if (!Array.isArray(meeting.turns) || meeting.turns.length === 0) problems.push('at least one transcript turn is required');
  if (meeting.template && !TEMPLATES[meeting.template]) problems.push('unknown template: ' + meeting.template);
  return problems;
}

function makeMeeting({ title, transcript, format, template, date, attendees }) {
  const turns = Array.isArray(transcript) ? transcript : parseTranscript(transcript, format);
  const meeting = {
    id: crypto.randomBytes(6).toString('hex'),
    title: String(title || 'Untitled meeting').trim(),
    date: date || new Date().toISOString().slice(0, 10),
    template: template || null,
    attendees: Array.isArray(attendees) && attendees.length
      ? attendees.map(String)
      : [...new Set(turns.map((t) => t.speaker))].filter((s) => s !== 'Unknown'),
    turns,
    createdAt: new Date().toISOString(),
  };
  const problems = validateMeeting(meeting);
  if (problems.length) throw new Error(problems.join('; '));
  return meeting;
}

function analyseMeeting(meeting) {
  const turns = meeting.turns || [];
  const items = extractItems(turns);
  const speakers = speakerStats(turns);
  const durationSeconds = turns.reduce((max, t) => Math.max(max, t.start || 0), 0);
  const unassigned = items.actions.filter((a) => !a.owner).length;
  const warnings = [];
  if (unassigned) warnings.push(unassigned + ' action item(s) have no clear owner');
  if (items.decisions.length === 0) warnings.push('no explicit decision was recorded');
  if (speakers.length > 1 && speakers[0].share > 70) {
    warnings.push(speakers[0].speaker + ' spoke ' + speakers[0].share + '% of the words');
  }
  return {
    id: meeting.id,
    title: meeting.title,
    date: meeting.date,
    template: meeting.template || null,
    attendees: meeting.attendees || speakers.map((s) => s.speaker),
    turnCount: turns.length,
    wordCount: turns.reduce((sum, t) => sum + wordsOf(t.text).length, 0),
    duration: durationSeconds ? formatClock(durationSeconds) : null,
    summary: summarise(turns),
    decisions: items.decisions,
    actions: items.actions,
    questions: items.questions,
    risks: items.risks,
    speakers,
    topics: topTopics(turns),
    warnings,
  };
}

function analyseText(transcript, options = {}) {
  return analyseMeeting(makeMeeting({ title: options.title || 'Meeting', transcript, ...options }));
}

function reportToMarkdown(report) {
  const lines = [];
  lines.push('# ' + report.title);
  lines.push('');
  lines.push('- Date: ' + report.date);
  if (report.attendees && report.attendees.length) lines.push('- Attendees: ' + report.attendees.join(', '));
  if (report.duration) lines.push('- Transcript span: ' + report.duration);
  lines.push('- Turns: ' + report.turnCount + ' · Words: ' + report.wordCount);
  lines.push('');
  const section = (heading, rows, render) => {
    lines.push('## ' + heading);
    lines.push('');
    if (!rows.length) lines.push('_None recorded._');
    else for (const row of rows) lines.push(render(row));
    lines.push('');
  };
  section('Summary', report.summary, (s) => '- ' + s.text + ' — ' + s.speaker + (s.at ? ' (' + s.at + ')' : ''));
  section('Decisions', report.decisions, (d) => '- ' + d.text + ' — ' + d.speaker);
  section('Action items', report.actions, (a) =>
    '- [ ] ' + a.text + (a.owner ? ' **(' + a.owner + (a.due ? ', by ' + a.due : '') + ')**' : a.due ? ' **(by ' + a.due + ')**' : ''));
  section('Open questions', report.questions, (q) => '- ' + q.text + ' — ' + q.speaker);
  section('Risks and blockers', report.risks, (r) => '- ' + r.text + ' — ' + r.speaker);
  section('Speaker balance', report.speakers, (s) =>
    '- ' + s.speaker + ': ' + s.share + '% of words, ' + s.turns + ' turns, ' + s.questions + ' questions');
  if (report.topics.length) {
    lines.push('## Topics');
    lines.push('');
    lines.push(report.topics.map((t) => t.term + ' (' + t.count + ')').join(', '));
    lines.push('');
  }
  if (report.warnings.length) {
    lines.push('## Worth a second look');
    lines.push('');
    for (const warning of report.warnings) lines.push('- ' + warning);
    lines.push('');
  }
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* Search + store                                                      */
/* ------------------------------------------------------------------ */

function searchMeetings(meetings, query, limit = 10) {
  const terms = wordsOf(query).filter((w) => !STOPWORDS.has(w));
  if (!terms.length) return [];
  const results = [];
  for (const meeting of meetings) {
    const haystack = (meeting.title + ' ' + meeting.turns.map((t) => t.speaker + ' ' + t.text).join(' ')).toLowerCase();
    let score = 0;
    const matched = [];
    for (const term of terms) {
      const hits = haystack.split(term).length - 1;
      if (hits) { score += Math.log1p(hits); matched.push(term); }
    }
    if (score > 0) {
      const snippetTurn = meeting.turns.find((t) => terms.some((term) => t.text.toLowerCase().includes(term)));
      results.push({
        id: meeting.id,
        title: meeting.title,
        date: meeting.date,
        score: Math.round(score * 100) / 100,
        matched,
        snippet: snippetTurn ? snippetTurn.speaker + ': ' + snippetTurn.text.slice(0, 180) : '',
      });
    }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

class Store {
  constructor(file) {
    this.file = file;
    this.meetings = [];
    if (file && fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.meetings = Array.isArray(parsed) ? parsed : parsed.meetings || [];
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(path.resolve(this.file)), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ meetings: this.meetings }, null, 2) + '\n');
    fs.renameSync(tmp, this.file);
  }

  add(meeting) {
    this.meetings.push(meeting);
    this.save();
    return meeting;
  }

  get(id) {
    return this.meetings.find((m) => m.id === id || m.id.startsWith(String(id))) || null;
  }

  remove(id) {
    const before = this.meetings.length;
    this.meetings = this.meetings.filter((m) => m.id !== id);
    if (this.meetings.length !== before) this.save();
    return this.meetings.length !== before;
  }

  list() {
    return this.meetings.map((m) => ({
      id: m.id, title: m.title, date: m.date, template: m.template,
      attendees: m.attendees, turns: m.turns.length,
    }));
  }
}

module.exports = {
  redactSecrets,
  parseTranscript,
  detectFormat,
  parseTimestamp,
  formatClock,
  extractItems,
  speakerStats,
  topTopics,
  summarise,
  TEMPLATES,
  validateMeeting,
  makeMeeting,
  analyseMeeting,
  analyseText,
  reportToMarkdown,
  searchMeetings,
  Store,
};
