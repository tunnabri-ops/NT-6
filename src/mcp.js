'use strict';
/**
 * Minimal MCP stdio server (newline-delimited JSON-RPC).
 * Tools are read/analyse only, plus add_meeting for saving a
 * transcript the user supplied. Nothing here reaches the network.
 */
const readline = require('node:readline');
const core = require('./core');

const TOOLS = [
  {
    name: 'analyse_transcript',
    description: 'Analyse a meeting transcript (plain "Name: words", WebVTT, SRT or JSON) and return decisions, action items with owners, open questions, risks, speaker balance and an extractive summary.',
    inputSchema: {
      type: 'object',
      properties: {
        transcript: { type: 'string' },
        title: { type: 'string' },
        format: { type: 'string', enum: ['auto', 'text', 'vtt', 'srt', 'json'] },
      },
      required: ['transcript'],
    },
  },
  {
    name: 'list_meetings',
    description: 'List saved meetings (id, title, date, attendees, turn count).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_meeting_report',
    description: 'Get the structured report for a saved meeting by id, as JSON and Markdown.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'search_meetings',
    description: 'Search saved meetings by keyword; returns ranked matches with snippets.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  },
  {
    name: 'add_meeting',
    description: 'Save a user-supplied transcript as a meeting and return its report.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        transcript: { type: 'string' },
        template: { type: 'string' },
      },
      required: ['title', 'transcript'],
    },
  },
  {
    name: 'list_templates',
    description: 'List the built-in meeting templates with agendas.',
    inputSchema: { type: 'object', properties: {} },
  },
];

function callTool(store, name, args = {}) {
  switch (name) {
    case 'analyse_transcript': {
      const report = core.analyseText(args.transcript || '', {
        title: args.title || 'Meeting',
        format: args.format || 'auto',
      });
      return { report, markdown: core.reportToMarkdown(report) };
    }
    case 'list_meetings':
      return { meetings: store.list() };
    case 'get_meeting_report': {
      const meeting = store.get(args.id);
      if (!meeting) throw new Error('meeting not found: ' + args.id);
      const report = core.analyseMeeting(meeting);
      return { report, markdown: core.reportToMarkdown(report) };
    }
    case 'search_meetings':
      return { results: core.searchMeetings(store.meetings, args.query || '') };
    case 'add_meeting': {
      const meeting = core.makeMeeting({
        title: args.title,
        transcript: args.transcript || '',
        template: args.template || undefined,
      });
      store.add(meeting);
      return { id: meeting.id, report: core.analyseMeeting(meeting) };
    }
    case 'list_templates':
      return { templates: core.TEMPLATES };
    default:
      throw new Error('unknown tool: ' + name);
  }
}

function start({ dataFile } = {}) {
  const store = new core.Store(dataFile);
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const reply = (result) => process.stdout.write(
      JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\n');
    const fail = (code, text) => process.stdout.write(
      JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code, message: text } }) + '\n');
    try {
      if (message.method === 'initialize') {
        reply({
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'nt-6', version: '1.0.0' },
        });
      } else if (message.method === 'tools/list') {
        reply({ tools: TOOLS });
      } else if (message.method === 'tools/call') {
        const result = callTool(store, message.params.name, message.params.arguments);
        reply({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
      } else if (message.method === 'ping') {
        reply({});
      } else if (message.id !== undefined) {
        fail(-32601, 'method not found: ' + message.method);
      }
    } catch (error) {
      fail(-32000, error.message);
    }
  });
}

module.exports = { TOOLS, callTool, start };
