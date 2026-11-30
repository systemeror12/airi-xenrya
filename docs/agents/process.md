# Process maps

Process maps are source-of-truth docs for the actors, steps, handoffs, systems of record, and exception paths of a process.
The `process-map` skill writes them.

## Layout

- `docs/ai/process/<process>.md` holds one process: its as-is, its to-be, and the gaps between them, with each unknown listed.

## Reading rules

- **Missing files**: continue without them. The `process-map` skill writes them.
- **Actors**: the actors of a spec or a requirement come from the Actors table of the map, by the same names.
- **Workflow**: new work builds the to-be workflow. Each gap row names one change that it makes.
  If work changes the process in a way that no gap row names, tell the user.
