const strategyFlag = 'recovery_strategy';
const model = process.env.OLLAMA_MODEL || 'qwen2.5:0.5b';
const ollama = 'http://127.0.0.1:11434';

export async function checkLocalModel() {
  const response = await fetch(`${ollama}/api/tags`, { signal: AbortSignal.timeout(3000) })
    .catch(() => { throw new Error('Start Ollama before running the experiment batch'); });
  if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}`);
  const { models } = await response.json();
  if (!models?.some(entry => entry.name === model || entry.name === `${model}:latest`)) {
    throw new Error(`Pull the configured model before running the batch: ${model}`);
  }
}

export async function createExperiment(identifier) {
  if (!process.env.FLAGSMITH_ENVIRONMENT_KEY) throw new Error('Set FLAGSMITH_ENVIRONMENT_KEY');
  const { Flagsmith } = await import('@flagsmith/nodejs').catch(error => {
    if (error.code === 'ERR_MODULE_NOT_FOUND') {
      throw new Error('Flagsmith SDK unavailable. Run npm install and verify @flagsmith/nodejs is installed.');
    }
    throw error;
  });
  const client = new Flagsmith({
    environmentKey: process.env.FLAGSMITH_ENVIRONMENT_KEY,
    enableEvents: true,
  });
  try {
    const identity = await client.getIdentityFlags(identifier);
    const flags = Object.fromEntries(
      ['experiment_enabled', 'chaos_engine_enabled', 'ai_recovery_kill_switch']
        .map(name => [name, identity.getFlag(name).enabled]),
    );
    const requiredStates = {
      experiment_enabled: true,
      chaos_engine_enabled: true,
      ai_recovery_kill_switch: false,
    };
    const blockingFlags = Object.entries(requiredStates)
      .filter(([name, enabled]) => flags[name] !== enabled)
      .map(([name, enabled]) => `${name} must be ${enabled ? 'ON' : 'OFF'}`);
    if (blockingFlags.length) {
      throw new Error(`Experiment disabled by Flagsmith controls: ${blockingFlags.join(', ')}`);
    }
    const flag = identity.getFlag(strategyFlag);
    const strategy = flag.value === 'control' ? 'deterministic' : flag.value === 'ai' ? 'ai' : null;
    if (!flag.enabled || !flag.experiment?.inExperiment || !strategy || !flag.variant) {
      throw new Error('Identity is missing an active Flagsmith experiment assignment');
    }
    return {
      flags: { ...flags, experimentId: flag.experiment.id, variant: flag.variant, value: flag.value },
      strategy,
      expose: () => client.trackExposureEvent(strategyFlag, { identifier, value: flag.variant }),
      convert: value => client.trackEvent('recovery_success', { identifier, value }),
      close: () => client.close(),
    };
  } catch (error) {
    await client.close();
    throw error;
  }
}

export async function modelDecision({ baseline, incident, actions, signal }) {
  const response = await fetch(`${ollama}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal,
    body: JSON.stringify({
      model,
      stream: false,
      options: { temperature: 0, num_predict: 160, num_ctx: 2048 },
      format: {
        type: 'object',
        properties: { diagnosis: { type: 'string' }, action: { type: 'string', enum: [...actions, 'escalate'] } },
        required: ['diagnosis', 'action'],
      },
      messages: [
        { role: 'system', content: 'Diagnose one checkout incident. Choose exactly one action. restore_orders_availability resumes an unavailable orders service (HTTP 503). reset_simulated_database_connection reconnects orders to its database (HTTP 504). restore_orders_latency removes added delay (slow HTTP 200). Use escalate if none fits. Keep diagnosis to one short sentence. Return JSON with action first, then diagnosis.' },
        { role: 'user', content: JSON.stringify({ baseline, incident, actions }) },
      ],
    }),
  });
  if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}`);
  const payload = await response.json();
  const decision = JSON.parse(payload.message?.content);
  if (!decision || typeof decision.diagnosis !== 'string' ||
      decision.diagnosis.length > 500 || ![...actions, 'escalate'].includes(decision.action)) {
    throw new Error('Ollama returned an invalid recovery decision');
  }
  return { diagnosis: decision.diagnosis, action: decision.action, model };
}
