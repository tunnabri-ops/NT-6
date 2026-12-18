'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const core = require('./core');

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) reject(new Error('request body too large'));
      else chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

function createServer({ dataFile } = {}) {
  const store = new core.Store(dataFile);
  const indexFile = path.join(__dirname, '..', 'public', 'index.html');
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(indexFile, 'utf8'));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/meetings') {
        return sendJson(res, 200, { meetings: store.list() });
      }
      if (req.method === 'GET' && url.pathname === '/api/templates') {
        return sendJson(res, 200, { templates: core.TEMPLATES });
      }
      if (req.method === 'GET' && url.pathname === '/api/search') {
        return sendJson(res, 200, { results: core.searchMeetings(store.meetings, url.searchParams.get('q') || '') });
      }
      const meetingMatch = url.pathname.match(/^\/api\/meetings\/([\w-]+)(\/report|\/markdown)?$/);
      if (meetingMatch && req.method === 'GET') {
        const meeting = store.get(meetingMatch[1]);
        if (!meeting) return sendJson(res, 404, { error: 'meeting not found' });
        const report = core.analyseMeeting(meeting);
        if (meetingMatch[2] === '/markdown') {
          res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' });
          return res.end(core.reportToMarkdown(report));
        }
        return sendJson(res, 200, meetingMatch[2] === '/report' ? { report } : { meeting, report });
      }
      if (meetingMatch && req.method === 'DELETE') {
        return sendJson(res, store.remove(meetingMatch[1]) ? 200 : 404, { removed: meetingMatch[1] });
      }
      if (req.method === 'POST' && url.pathname === '/api/analyse') {
        const body = await readBody(req);
        const report = core.analyseText(body.transcript || '', {
          title: body.title || 'Meeting',
          format: body.format || 'auto',
          template: body.template || undefined,
        });
        return sendJson(res, 200, { report, markdown: core.reportToMarkdown(report) });
      }
      if (req.method === 'POST' && url.pathname === '/api/meetings') {
        const body = await readBody(req);
        const meeting = core.makeMeeting({
          title: body.title,
          transcript: body.transcript || '',
          format: body.format || 'auto',
          template: body.template || undefined,
          date: body.date || undefined,
        });
        store.add(meeting);
        return sendJson(res, 201, { meeting, report: core.analyseMeeting(meeting) });
      }
      return sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      return sendJson(res, 400, { error: error.message });
    }
  });
}

function start({ port = 4176, dataFile } = {}) {
  const server = createServer({ dataFile });
  server.listen(port, '127.0.0.1', () => {
    console.log('NT-6 studio: http://127.0.0.1:' + port + '  (local only, Ctrl+C to stop)');
  });
  return server;
}

module.exports = { createServer, start };
