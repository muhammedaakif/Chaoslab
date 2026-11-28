import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readRuns, summarize } from './report.mjs';
import { scenarios } from './scenarios.mjs';

const html = await readFile(new URL('./dashboard.html', import.meta.url));
let active;
let lastFailure;
let liveEvents = [];

function json(response, status, data) {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    .end(JSON.stringify(data));
}

createServer(async (request, response) => {
  if (request.headers.host !== '127.0.0.1:3000') return json(response, 403, { error: 'Use 127.0.0.1:3000' });
  const url = new URL(request.url, 'http://127.0.0.1:3000');
  try {
    if (request.method === 'GET' && url.pathname === '/') {
      return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
    }
    if (request.method === 'GET' && url.pathname === '/api/runs') {
      const runs = await readRuns();
      runs.sort((left, right) => right.events[0]?.timestamp?.localeCompare(left.events[0]?.timestamp) || 0);
      return json(response, 200, { running: Boolean(active), liveEvents, lastFailure, runs, summary: summarize(runs) });
    }
    if (request.method === 'POST' && url.pathname === '/api/stop') {
      if (request.headers.origin !== 'http://127.0.0.1:3000') return json(response, 403, { error: 'Use the local dashboard' });
      if (!active?.connected) return json(response, 409, { error: 'No active run' });
      active.send('stop', error => { if (error) lastFailure = 'Run already closed'; });
      return json(response, 202, { stopping: true });
    }
    if (request.method === 'POST' && url.pathname === '/api/runs') {
      if (request.headers.origin !== 'http://127.0.0.1:3000') return json(response, 403, { error: 'Use the local dashboard' });
      if (active) return json(response, 409, { error: 'A dashboard run is active' });
      const scenario = url.searchParams.get('scenario');
      const mode = url.searchParams.get('mode');
      if (!scenarios.includes(scenario) || !['deterministic', 'ai', 'experiment'].includes(mode)) {
        return json(response, 400, { error: 'Select a valid scenario and strategy' });
      }
      lastFailure = null;
      liveEvents = [];
      active = spawn(process.execPath, [fileURLToPath(new URL('./run.mjs', import.meta.url)), scenario, mode], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
      active.on('message', entry => liveEvents.push(entry));
      active.on('error', error => { lastFailure = error.message; });
      active.on('close', code => {
        active = undefined;
        if (code !== 0 && !lastFailure) lastFailure = 'Run ended unsuccessfully. Check the latest report.';
      });
      return json(response, 202, { started: true });
    }
    return json(response, 404, { error: 'Unknown endpoint' });
  } catch {
    return json(response, 500, { error: 'Unable to read run reports' });
  }
}).listen(3000, '127.0.0.1', () => console.log('ChaosLab dashboard http://127.0.0.1:3000'));
