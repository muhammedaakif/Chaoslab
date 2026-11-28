# Progress

- Implemented loopback services, three application-level faults, deterministic recovery, and JSON reports.
- Added the dashboard, Ollama adapter, Flagsmith adapter, batch runner, and statistical report.
- Five automated tests passed. An HTTP smoke test verified dashboard start, persistence, and cancellation cleanup.
- Verified live local inference with Ollama and `qwen2.5:0.5b`. After clarifying the prompt's action descriptions, inference took 1.4–3.3 seconds across three standalone runs. Orders unavailability recovered in 1.57 seconds. Database and latency runs timed out after the model chose an inapplicable action. All three runs saved raw reports.
- Verified live Flagsmith assignment to both arms in experiment 1517. Warehouse exposure and conversion counts still need dashboard verification.
- Completed scored batch `a7c254dc-cf28-4e44-b4b1-31911f38d844`. Control recovered 16/16 runs and AI recovered 1/14. The AI arm chose an inapplicable action in 12 runs and returned an invalid decision in one.
