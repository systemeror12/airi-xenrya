# Tech stack

The stack file is a source-of-truth doc for what the system is built on, with one row for each layer.
The `tech-stack` skill writes it, with an ADR for each choice that is hard to reverse. The `specs` and `implement` skills build on it.

## Layout

- `docs/ai/stack.md` holds the stack: the choice, version, and drivers of each layer, the candidates that each layer weighed, and its Decisions table.
- Its ADRs go in the ADR directory of the owning context. `docs/agents/domain.md` names these directories.
- Until the file exists, the Project Map in `AGENTS.md` describes the stack.

## Reading rules

- **Missing file**: continue with what the code already uses. The `tech-stack` skill writes the file.
- **Provisional**: a layer marked provisional waits on its Decisions row. Work that depends on it is a gap until the row is resolved.
- **New layers**: work can add a layer that the stack does not list, for example a queue or a search engine. It can also replace a chosen layer.
  Before you build such work, tell the user, or use `tech-stack` in its change mode.
