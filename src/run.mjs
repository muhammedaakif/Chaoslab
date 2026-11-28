import { randomUUID } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { createExperiment, modelDecision } from './integrations.mjs';
import { scenarios } from './scenarios.mjs';

const scenario = process.argv[2] ?? scenarios[0];
const mode = process.argv[3] ?? 'deterministic';
if (!scenarios.includes(scenario) || !['deterministic', 'ai', 'experiment'].includes(mode)) {
  console.error(`Usage: run.mjs [${scenarios.join('|')}] [deterministic|ai|experiment]`);
  process.exit(2);
}

const servers = [];
const events = [];
const runId = randomUUID();
const probeIntervalMs = 50;
const recoveryDeadlineMs = 30000;
const healthyLatencyMs = 150;
let fault = null;
let cleanupTimer;
let onset;

function record(event, fields = {}) {
  const entry = { event, timestamp: new Date().toISOString(), ...fields };
  events.push(entry);
  if (process.connected) process.send(entry);
}

async function serve(handler) {
  const server = createServer(async (request, response) => {
    if (request.method !== 'GET' || request.url !== '/checkout') {
      response.writeHead(404).end();
      return;
    }
    try {
      const status = await handler();
      response.writeHead(status).end();
    } catch {
      response.writeHead(502).end();
    }
  });
  servers.push(server);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${server.address().port}/checkout`;
}

async function requestStatus(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(800) });
  await response.arrayBuffer();
  return response.status;
}

async function probe(gateway) {
  const start = performance.now();
  const status = await requestStatus(gateway).catch(() => 0);
  return { status, latencyMs: Math.round(performance.now() - start) };
}

function isHealthy(sample) {
  return sample.status === 200 && sample.latencyMs <= healthyLatencyMs;
}

const recoveryActions = {
  unavailability: 'restore_orders_availability',
  database: 'reset_simulated_database_connection',
  latency: 'restore_orders_latency',
};

function recover(action) {
  const applied = fault !== null && recoveryActions[fault] === action;
  if (applied) fault = null;
  record('recovery_action', { action, target: 'orders', applied });
}

const result = {
  runId,
  scenario,
  mode,
  batchId: process.env.CHAOSLAB_BATCH_ID ?? null,
  strategy: mode === 'experiment' ? null : mode,
  success: false,
  recoveryMs: null,
  recoveryDeadlineMs,
  events,
};

let experiment;
const stop = new AbortController();
process.once('SIGTERM', () => stop.abort());
process.once('SIGINT', () => stop.abort());
process.on('message', message => {
  if (message === 'stop') stop.abort();
});
process.once('disconnect', () => stop.abort());

try {
  if (mode === 'experiment') {
    experiment = await createExperiment(runId);
    result.strategy = experiment.strategy;
    result.flags = experiment.flags;
    record('variant_assigned', { strategy: result.strategy });
  }
  const payments = await serve(() => 200);
  const orders = await serve(async () => {
    if (fault === 'unavailability') return 503;
    if (fault === 'database') return 504;
    if (fault === 'latency') await delay(275);
    return requestStatus(payments);
  });
  const gateway = await serve(() => requestStatus(orders));

  // Warm the upstream connections before scoring baseline health.
  await probe(gateway);
  const baseline = await probe(gateway);
  record('baseline', baseline);
  if (!isHealthy(baseline)) throw new Error('Baseline checkout failed its health threshold');
  stop.signal.throwIfAborted();

  onset = performance.now();
  fault = scenario;
  record('fault_started', { target: 'orders' });
  cleanupTimer = setTimeout(() => {
    fault = null;
    record('fault_expired');
  }, recoveryDeadlineMs);

  const incident = await probe(gateway);
  record('fault_probe', incident);
  if (isHealthy(incident)) throw new Error('Fault did not degrade checkout');
  record('fault_detected', { detectionMs: Math.round(performance.now() - onset) });
  stop.signal.throwIfAborted();
  experiment?.expose();
  if (result.strategy === 'ai') {
    const started = performance.now();
    const inferenceSignal = AbortSignal.any([stop.signal, AbortSignal.timeout(25000)]);
    try {
      const decision = await modelDecision({ baseline, incident, actions: Object.values(recoveryActions), signal: inferenceSignal });
      record('ai_decision', decision);
      if (decision.action !== 'escalate') recover(decision.action);
    } finally {
      record('inference_finished', { latencyMs: Math.round(performance.now() - started) });
    }
  } else {
    const diagnosis = { 503: 'unavailability', 504: 'database', 200: 'latency' }[incident.status];
    if (diagnosis) recover(recoveryActions[diagnosis]);
  }

  let consecutiveHealthy = 0;
  while (performance.now() - onset < recoveryDeadlineMs) {
    stop.signal.throwIfAborted();
    const sample = await probe(gateway);
    record('verification_probe', sample);
    consecutiveHealthy = isHealthy(sample) ? consecutiveHealthy + 1 : 0;
    if (consecutiveHealthy === 3 && performance.now() - onset < recoveryDeadlineMs) {
      result.success = true;
      result.recoveryMs = Math.round(performance.now() - onset);
      record('recovery_verified');
      experiment?.convert(result.recoveryMs);
      break;
    }
    await delay(probeIntervalMs);
  }
  if (!result.success) record('recovery_timed_out');
} catch (error) {
  result.cancelled = stop.signal.aborted;
  record(result.cancelled ? 'run_cancelled' : 'run_error', { message: error.message });
} finally {
  clearTimeout(cleanupTimer);
  fault = null;
  await Promise.all(servers.filter(server => server.listening).map(server =>
    new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    })
  ));
  record('sandbox_closed');
  try {
    await experiment?.close();
  } catch {
    record('experiment_flush_failed');
  }
}

const resultsDirectory = new URL('../results/', import.meta.url);
await mkdir(resultsDirectory, { recursive: true });
const temporary = new URL(`${runId}.tmp`, resultsDirectory);
await writeFile(temporary, JSON.stringify(result, null, 2) + '\n');
await rename(temporary, new URL(`${runId}.json`, resultsDirectory));
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.success ? 0 : 1;
if (process.connected) process.disconnect();
