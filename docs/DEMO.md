# Demo and submission draft

1. Show the checkout path and run a deterministic latency incident. Open the timeline and show fault onset, the selected action, and verified restoration.
2. Run the local AI arm and show its diagnosis, elapsed inference time, and proposed action. Show a failed decision if one occurred in the collected batch.
3. Show the active Flagsmith experiment, randomized assignment, and the recovery-success metric. Enable the kill switch, show that a new experiment run is blocked, and turn it back off.
4. Show results for a completed batch, including sample sizes, failures, uncertainty, and the raw export. Explain what the experiment measured and one limitation.

**Submission description.** ChaosLab is a local chaos engineering sandbox that compares deterministic and LLM-guided recovery. Flagsmith assigns recovery strategies and records verified recovery events. The runner injects equivalent faults, times restoration, and preserves failed runs for reproducible analysis.
