# Architecture

The Node dashboard starts a runner subprocess and receives timeline events over IPC. The runner creates a gateway, orders, and mock payments HTTP service on ephemeral loopback ports, injects an application-level fault into orders, and verifies checkout through the gateway. The CLI and batch runner use the same execution path.

The Flagsmith adapter checks controls and stores a run-specific allocation before injection. The runner records exposure at recovery invocation and sends conversion after verification. The AI adapter sends structured probes to local Ollama and validates its response before the sandbox applies any action.

The runner writes reports atomically to local JSON. The dashboard and report command read those files. Closing a sandbox releases its listeners. Each run has its own fault state and a 30-second fault lifetime.
