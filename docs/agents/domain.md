# Domain docs

The glossaries and ADRs are source-of-truth docs. Read them before you explore the code.

## Layout

This repository has two contexts. `GLOSSARY-MAP.md` at the root lists them.
Read the glossary of each context that the work touches.

| Context | Covers | Glossary | ADRs |
| --- | --- | --- | --- |
| client | Everything outside `server/`, and project-wide decisions | `GLOSSARY.md` | `docs/ai/adr/` |
| server | The hosted backend in `server/` | `server/GLOSSARY.md` | `server/docs/ai/adr/` |

- Name each ADR `YYYY-MM-DD-<slug>.md`.
- For a server ADR, also obey the ADR rules in `server/AGENTS.md`.

## Reading rules

- **Missing files**: continue without them. The `domain-modeling` skill writes the glossaries and ADRs when terms and decisions settle.
- **Glossary terms**: name each domain concept with its glossary term in issue titles, specs, tickets, tests, and code.
  The term replaces each synonym that its entry lists under `_Avoid_`. A concept with no glossary entry is a gap. Tell the user about it.
- **ADR conflicts**: if your output contradicts an ADR, name the ADR and tell why to reopen it.
