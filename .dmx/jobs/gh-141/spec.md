---
ticket: gh-141
branch: chore-gh-141-triage-perfloop-findings
summary: Triage the 21 perfloop correctness findings into individually scoped tickets
ticketing: github-issues
---

# Triage perfloop correctness findings

**Ticket:** [#141](https://github.com/AB-Copenhagen/SAMS/issues/141)
**Type:** chore
**Branch:** chore-gh-141-triage-perfloop-findings

---

## Context

A correctness review pass ("perfloop") surfaced 21 proposed findings spanning unrelated areas of the codebase — concurrency bugs, silent data loss, and derived-value drift (tracked as a single checklist in #141). None have been triaged, prioritized, or split into actionable tickets yet. Per this repo's one-issue-per-branch convention, #141 itself is not a unit of work — it's an index. This ticket's job is the triage step only: review, prioritize, and split #141's findings into their own scoped tickets (one per finding, each getting its own branch/PR later). It does not fix any of the underlying bugs.

## Scope

- Review all 21 findings in #141 for duplicates, overlap, or any that no longer reproduce
- Assign a rough priority/severity ordering across the 4 families (Concurrent access, State & sequence, Values & results, Other correctness)
- Draft a one-issue-per-finding breakdown (title, repro/context, affected component, proposed fix sketch) for each finding, derived from #141's existing description plus a source-code check of the named component
- Create the individual GitHub issues, each linking back to #141
- Update #141 to link each checklist item to its new issue (or close #141 once fully split, developer's call at that point)

## Out of Scope

- Actually implementing any of the 21 fixes — each becomes its own ticket/branch once split out, worked on separately
- The one finding dropped from #141 as incomplete ("converges on `refreshCustomerExternalData` ×2") — out of scope until re-supplied with a title/context

## Technical Approach

- No code changes on this branch — this is a planning/GitHub-issues-only ticket. `tasks.md`'s phases produce: (1) a reviewed/prioritized breakdown for the developer to confirm, then (2) the actual `gh issue create` calls, one per finding, only after that confirmation (bulk-creating 21 issues is a visible, org-wide action — not done without a review step first, same as #141 itself).
- Each new issue's body follows #141's existing format for that finding (title, component, category) plus whatever additional repro detail a quick look at the named component adds — not a full fix design, just enough to scope the ticket.
- Labeling mirrors #141 (`bug`), plus consider whether family-level labels (e.g. `concurrency`, `data-integrity`) are worth creating — flagged as a question below rather than assumed.

---

## Questions
<!-- Answer each question below before running /dmx/plan. -->

1. Should new family-level labels (e.g. `concurrency`, `data-integrity`) be created in the repo, or is the existing `bug` label sufficient for all 21?
   Answer: Just `bug` for all — no new labels.

2. Once all 21 are split into their own issues, should #141 be closed (fully superseded) or kept open as a standing index with links to each?
   Answer: Keep #141 open as a standing index; edit its checklist to link each item to its new issue.

3. Any finding(s) that should NOT be split out yet — e.g. already known/fixed, a duplicate of another, or lower priority enough to leave bundled in #141 for now?
   Answer: No — split all 21.
