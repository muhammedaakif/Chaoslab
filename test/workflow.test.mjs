import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { directory, summarize } from '../src/report.mjs';
import { scenarios } from '../src/scenarios.mjs';

const run = promisify(execFile);

for (const scenario of scenarios) {
  test(`deterministic recovery from ${scenario}`, async () => {
    const { stdout } = await run(process.execPath, ['src/run.mjs', scenario]);
    const result = JSON.parse(stdout);
    assert.equal(result.success, true);
    assert.equal(result.events.filter(event => event.event === 'verification_probe').length, 3);
    assert.equal(result.events.find(event => event.event === 'recovery_action').applied, true);
    assert.equal(result.events.at(-1).event, 'sandbox_closed');
    assert.deepEqual(JSON.parse(await readFile(new URL(`${result.runId}.json`, directory), 'utf8')), result);
  });
}

test('experiment refuses to run without credentials', async () => {
  await assert.rejects(run(process.execPath, ['src/run.mjs', 'database', 'experiment'], {
    env: { ...process.env, FLAGSMITH_ENVIRONMENT_KEY: '' },
  }), error => {
    const result = JSON.parse(error.stdout);
    assert.equal(result.strategy, null);
    assert.match(result.events[0].message, /FLAGSMITH_ENVIRONMENT_KEY/);
    return true;
  });
});

test('scored failures count at the recovery deadline', () => {
  const result = { mode: 'experiment', strategy: 'ai', success: false, recoveryDeadlineMs: 30000,
    events: [{ event: 'fault_detected' }] };
  const [, ai] = summarize([result, { ...result, cancelled: true }, { ...result, mode: 'ai' }]);
  assert.equal(ai.runs, 1);
  assert.equal(ai.successes, 0);
  assert.equal(ai.meanMs, 30000);
});
