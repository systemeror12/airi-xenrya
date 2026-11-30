# Requirements

Requirements are source-of-truth docs. The `requirements` skill writes them, and `specs` builds from them.
Read the requirements of an area before you write a spec or a ticket for it.

## Layout

- `docs/ai/requirements/<area>.md` holds the requirements of one area: its business, functional, and non-functional rungs, then its Decisions table.
- `docs/ai/requirements/trace.md` holds the trace matrix. The `trace-matrix` skill keeps it current.

## Legacy

None. This repository is not a rewrite of an old system.

## IDs

- `BR-NNN` is for business, `FR-NNN` is for functional, and `NFR-NNN` is for non-functional requirements.
  Number each kind across the repository, after its highest existing ID.
- Each entry starts with a heading `### <ID> · <title>`.
- Do not reuse an ID. A requirement that no longer holds keeps its entry, with a `Retired: <date>, <reason>` line under its heading.

## Citing

- **Specs**: a rule built from a requirement cites its ID as its source, for example "(FR-012)".
- **Tickets**: the header line of a build ticket names the requirement IDs that its stories cover.
- **Tests**: a test that proves the acceptance criteria of a requirement has its ID in its name.

## Reading rules

- **Missing files**: continue without them. The `requirements` skill writes them.
- **Gaps**: a requirement tagged `unknown`, or one with an open Decisions row, is a gap. Carry it into the Decisions of the spec.
- **Violated**: an `NFR` marked **Violated** is a rule that the system breaks today. Its fix is work for a spec, not a change to the requirement.
