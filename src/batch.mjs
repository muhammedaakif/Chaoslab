import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { scenarios } from './scenarios.mjs';
import { checkLocalModel } from './integrations.mjs';

const repetitions = Number(process.argv[2] ?? 10);
if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > 100) {
  throw new Error('Repetitions per scenario must be an integer from 1 to 100');
}
if (!process.env.FLAGSMITH_ENVIRONMENT_KEY) throw new Error('Set FLAGSMITH_ENVIRONMENT_KEY');
await checkLocalModel();

const schedule = Array.from({ length: repetitions }, () => scenarios).flat();
for (let index = schedule.length - 1; index > 0; index--) {
  const random = Math.floor(Math.random() * (index + 1));
  [schedule[index], schedule[random]] = [schedule[random], schedule[index]];
}
let child;
let stopped = false;
const batchId = randomUUID();
console.log('Batch', batchId);
process.on('SIGINT', () => {
  stopped = true;
  if (child?.connected) child.send('stop', () => {});
});
for (const scenario of schedule) {
  if (stopped) break;
  child = spawn(process.execPath, [fileURLToPath(new URL('./run.mjs', import.meta.url)), scenario, 'experiment'], {
    stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    env: { ...process.env, CHAOSLAB_BATCH_ID: batchId },
  });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  if (stopped) break;
  const run = JSON.parse(output);
  console.log(run.runId, scenario, run.strategy, run.success ? `${run.recoveryMs} ms` : 'failed');
  if (!run.events.some(event => event.event === 'fault_detected')) {
    console.error(run.events.at(0)?.message || 'Run ended before fault detection');
    process.exitCode = 1;
    break;
  }
}
