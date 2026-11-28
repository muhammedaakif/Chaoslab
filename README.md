# ChaosLab

ChaosLab compares rule-based recovery with LLM-guided recovery under controlled application failures.

## Run the deterministic sandbox

Use Node.js 22 or later. The command uses only built-in Node.js modules.

```powershell
npm.cmd run demo -- unavailability
npm.cmd run demo -- latency
npm.cmd run demo -- database
```

Each command launches disposable gateway, orders, and mock payments HTTP services on loopback. The runner probes checkout, injects an application-level fault into orders, applies a deterministic recovery action, and verifies three consecutive successful checkouts within the latency threshold. It measures elapsed time from fault injection through verification and saves a JSON report under `results/`.

The database scenario simulates a connection failure inside orders. Services share one disposable runner process and listen on ephemeral loopback ports.

## Dashboard and tests

```powershell
npm.cmd test
npm.cmd start
```

Open `http://127.0.0.1:3000`. Choose a fault and recovery strategy, watch the incident timeline, and download run data from the history panel. Stop aborts the dashboard's active run and triggers sandbox cleanup. Run the dashboard and batch sequentially to avoid competing for model capacity.

## Local AI

Install and start Ollama on Windows. Pull the default model and verify that one standalone run can use it.

```powershell
ollama pull qwen2.5:0.5b
npm.cmd run demo -- database ai
```

Set `OLLAMA_MODEL` in `.env` to use a different installed model. The model receives structured checkout probes and must return an allowlisted action or escalate. Inference errors and invalid responses are recorded as failures.

## Flagsmith A/B experiment

1. Run `npm.cmd install` and confirm `npm.cmd ls @flagsmith/nodejs` lists version 9.4.0.
2. In a dedicated Flagsmith environment, connect an Experimentation warehouse. Enable `experiment_enabled` and `chaos_engine_enabled`. Create `ai_recovery_kill_switch` and leave it off.
3. Create the enabled multivariate flag `recovery_strategy` with default value `control` and keyed variation `ai` with value `ai`. Create an occurrence metric for the exact event name `recovery_success` and use it in an experiment. Enroll 100% of identities and allocate 50% to the AI variation, with the remainder in control. Start the experiment.
4. Copy `.env.example` to `.env` and set `FLAGSMITH_ENVIRONMENT_KEY` to the dedicated environment's SDK key. Keep the file local.
5. Start a smoke run with `npm.cmd run demo -- database experiment` and verify the assignment and exposure in the Flagsmith experiment. A successful run also emits the conversion under the same identity. Changing the kill switch blocks new experiment runs at flag evaluation. The dashboard's Stop button controls the active local run.

See the [official Flagsmith setup guide](https://docs.flagsmith.com/experimentation/set-up-with-a-coding-agent).

```powershell
npm.cmd run experiment -- 10
npm.cmd run report -- <batch-id>
```

Replace `<batch-id>` with the value printed by the runner. See [experiment methodology](docs/EXPERIMENT_METHODOLOGY.md) and the [demo and submission draft](docs/DEMO.md).

## Measured results

Flagsmith experiment 1517 allocated 30 scored runs in batch `a7c254dc-cf28-4e44-b4b1-31911f38d844`. The AI arm used local Ollama with `qwen2.5:0.5b`.

| Outcome | Deterministic | AI |
| --- | ---: | ---: |
| Successful recoveries | 16/16 (100%) | 1/14 (7.1%) |
| Orders unavailable | 7/7 | 1/3 |
| Artificial latency | 4/4 | 0/6 |
| Simulated database connectivity failure | 5/5 | 0/5 |
| Mean capped recovery time | 199 ms | 27,950 ms |

The deterministic strategy recovered more often and had a lower capped mean in all three scenarios. Twelve AI runs selected an inapplicable action and one returned an invalid decision. The capped mean difference was 27.75 seconds (AI minus control), with an exploratory 95% bootstrap interval of 23.62–29.84 seconds. Failures count at the 30-second cap. This small batch had uneven arm counts per fault and used one model on a synthetic workload.
