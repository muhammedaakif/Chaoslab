# Experiment methodology

The run is the experimental unit. The synthetic workload probes checkout through gateway, orders, and mock payments. Each run starts with fresh services. The batch schedules equal numbers of the three fault types in shuffled order. Flagsmith independently assigns a fresh run ID to control or AI. Report realized counts by strategy and scenario because small batches can be imbalanced.

Both strategies see the same baseline and incident observations and use the same recovery action executor. The 30-second recovery window starts at fault injection. Success requires three consecutive HTTP 200 checkouts at or below 150 ms. AI inference time counts toward recovery. Setup failures and manual aborts remain in raw data and are excluded from scored results. Post-detection failures count at the 30-second cap.

Fix the model, batch size, timeout, and success criteria before collecting a scored batch. Run an unscored AI smoke run first to warm the model. Record the Flagsmith experiment ID, batch ID, model, and machine configuration. Export raw data and use the batch-specific report. Review scenario counts and treatment failures before interpreting the pooled difference. The bootstrap interval is exploratory and can be unreliable with small or imbalanced samples.

The sandbox simulates failures, and both policies have a small action space. Measurements describe this checkout workload. See the README for the scored batch results.
