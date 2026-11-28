import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { scenarios } from './scenarios.mjs';

export const directory = new URL('../results/', import.meta.url);

export async function readRuns() {
  const files = await readdir(directory).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return Promise.all(files.filter(file => file.endsWith('.json'))
    .map(async file => JSON.parse(await readFile(new URL(file, directory), 'utf8'))));
}

function scoredRuns(runs) {
  return runs.filter(run => run.mode === 'experiment' && !run.cancelled &&
    run.events.some(event => event.event === 'fault_detected'));
}

const cappedTime = run => run.success ? run.recoveryMs : run.recoveryDeadlineMs;

export function summarize(runs) {
  const eligible = scoredRuns(runs);
  return ['deterministic', 'ai'].map(strategy => {
    const group = eligible.filter(run => run.strategy === strategy);
    const times = group.map(cappedTime).sort((left, right) => left - right);
    const successes = group.filter(run => run.success).length;
    const mean = times.length ? times.reduce((sum, value) => sum + value, 0) / times.length : null;
    const percentile = fraction => times[Math.ceil(times.length * fraction) - 1] ?? null;
    return { strategy, runs: times.length, successes, successRate: times.length ? successes / times.length : null,
      meanMs: mean, medianMs: percentile(0.5), p95Ms: percentile(0.95) };
  });
}

function bootstrapDifference(runs) {
  const eligible = scoredRuns(runs).sort((left, right) => left.runId.localeCompare(right.runId));
  const control = eligible.filter(run => run.strategy === 'deterministic').map(cappedTime);
  const treatment = eligible.filter(run => run.strategy === 'ai').map(cappedTime);
  if (control.length < 2 || treatment.length < 2) return null;
  let seed = 42;
  function resampleMean(values) {
    let sum = 0;
    for (let index = 0; index < values.length; index++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      sum += values[Math.floor(seed / 2 ** 32 * values.length)];
    }
    return sum / values.length;
  }
  const differences = Array.from({ length: 5000 }, () => resampleMean(treatment) - resampleMean(control))
    .sort((left, right) => left - right);
  return [differences[125], differences[4874]];
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const batchId = process.argv[2];
  const runs = (await readRuns()).filter(run => !batchId || run.batchId === batchId);
  const [control, treatment] = summarize(runs);
  const difference = control.runs && treatment.runs ? treatment.meanMs - control.meanMs : null;
  console.log(JSON.stringify({
    batchId: batchId ?? null,
    control,
    treatment,
    byScenario: Object.fromEntries(scenarios.map(scenario => [
      scenario, summarize(runs.filter(run => run.scenario === scenario)),
    ])),
    aiMinusControlMs: difference,
    relativeDifference: difference !== null && control.meanMs > 0 ? difference / control.meanMs : null,
    exploratory95PercentBootstrapIntervalMs: bootstrapDifference(runs),
  }, null, 2));
}
