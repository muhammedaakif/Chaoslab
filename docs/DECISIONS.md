# Decisions

- Use Node.js and a dependency-light dashboard on the available Windows machine. The sandbox models dependency behaviour with HTTP services and application flags.
- Use Flagsmith as the allocation authority for scored runs. Standalone runs are for development and smoke testing.
- Apply a fixed cap to unsuccessful recovery times and report success separately.
