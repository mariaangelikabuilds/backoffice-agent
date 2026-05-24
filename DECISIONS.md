# cs2-backoffice-agent -- DECISIONS log

Every non-default choice with the reason. Updated as build proceeds.

## Framework

### D-001 · LangGraph state machine over a hand-rolled tool loop
**Date:** 2026-05-24
**Choice:** LangGraph for the agent control flow.
**Why:** Three concrete features pay rent in this specific problem:
1. **Persisted state across the approval gate.** The agent pauses at `awaiting_approval`, checkpoints the full graph state to Postgres via `MemorySaver`, and resumes on the human's POST with zero reconstruction logic. A hand-rolled loop would need bespoke serialization for the task + tool-call history + pending draft.
2. **Conditional edges for the approve/reject branch.** LangGraph's edge function receives the graph state and returns the next node name. The approve path routes to `send`, the reject path routes to `revise`. Implementing this cleanly in a hand-rolled loop means either a state machine switch or a series of `if` chains that the graph makes explicit and testable.
3. **Replayability for the audit log.** `MemorySaver` stores every state transition. A given `thread_id` can be replayed from the beginning, which is the mechanism cs4 uses to reconstruct full traces for the eval scorer. Hand-rolling an audit trail that supports forward-replay is a separate project.
**Trade-off:** Adds `@langchain/langgraph` and `@langchain/core` as dependencies. LangGraph's API surface is larger than it looks; changes in the `0.x` line break without deprecation warnings. The MemorySaver is adequate for portfolio scale but not production multi-tenant load.

## cs1 integration

### D-002 · Vendored type snapshot over workspace dependency
**Date:** 2026-05-24
**Choice:** `src/types/cs1-api.ts` is a vendored copy of the types in `cs1-labor-ph/API_CONTRACT.md v1`, not a workspace `package.json` import from the cs1 repo.
**Why:** Workspace dependencies require both repos to be in the same monorepo workspace (a pnpm/npm workspaces `package.json` at the root). The sprint root is not structured as a formal monorepo; each subdirectory is an independent git repo. Forcing a workspace link would require restructuring both repos' `package.json` and making the root a workspace root, which adds complexity that Phase 1 cannot absorb.
**Refresh policy:** Re-vendor whenever `cs1-labor-ph/API_CONTRACT.md` changes. Before committing the updated snapshot, run `diff src/types/cs1-api.ts <(extract types from API_CONTRACT.md)` to confirm no fields were silently dropped. The header comment in `cs1-api.ts` names the vendor date so the diff is anchored in time.
**Narrowing test:** `src/lib/sample-narrowing.ts` imports `QueryResponse` and `isRefusal`; `npm run typecheck` failing on that file means the vendored union is broken.
**Trade-off:** Manual refresh risk. If cs1 ships a v2 contract and cs2 is not updated in the same session, cs2's RAG tool will send v1-shaped requests to a v2 endpoint and get a runtime error. Mitigated by: (a) the v2 endpoint is `/api/v2/query` per cs1's API_CONTRACT.md versioning rule, so cs2 keeps working against `/api/query` until explicitly migrated, and (b) the header comment date makes staleness visible at code review.

## Persona and data

### D-003 · Fictional persona M. Cruz over real customer story
**Date:** 2026-05-24
**Choice:** Build the case study around a fictional but specific Filipino CPA, not a real customer.
**Why:** A real customer requires NDA navigation, sample data permissions, and timelines that do not fit a 2-week build. A fictional persona with a specific verifiable pain (BIR compliance pressure, per-client turnaround time, citation trust requirement) reads as credible to PH hiring loops while remaining publishable.
**Trade-off:** Loses the "named enterprise client" signal that some hiring loops screen for. Mitigated by the cs1 and cs3 launches which generate real public users.

### D-004 · Anthropic API-generated sample inbox over Enron-filtered dataset
**Date:** 2026-05-24
**Choice:** `scripts/generate-inbox.ts` calls Sonnet 4.6 to produce 20 seed emails matched to the M. Cruz persona, stored as `data/seed-inbox.jsonl`. (Initial DECISIONS.md entry proposed Enron-filtered emails; see below for the revision.)
**Original entry:** "Filtered subset of the Enron Email Dataset, reshaped to accounting context." That approach costs 4-6 hours of manual filtering to remove names, addresses, and non-accounting content before the emails are usable.
**Revised rationale (Phase 2 decision):** Generating from a deterministic prompt is faster, avoids Enron's named-person PII risk, and produces emails calibrated to the exact persona without manual reshaping. The generation script is committed and reproducible.
**Trade-off:** Synthetic emails lack the natural variance (typos, forwarded chain clutter, casual tone) that makes the Enron set valuable. Mitigated by prompting for varied tones, lengths, and urgencies in the generation script.

## Approval gate

### D-005 · Server-enforced approval, not UI-only
**Date:** 2026-05-24
**Choice:** The send endpoint refuses to dispatch without an approval token. UI button cannot bypass this.
**Why:** A UI-only gate is a vibe, not a guardrail. Server enforcement makes the audit trail real and demonstrable in the case study writeup.
**Trade-off:** A few extra lines of middleware.

## Tools

### D-006 · Read-only Gmail before write
**Date:** 2026-05-24
**Choice:** Agent has Gmail read scope only. Send is via a separate "draft" pathway that requires explicit approval.
**Why:** Smaller blast radius for any iteration-2 bug. Easier OAuth consent screen review.
**Trade-off:** Two-step send instead of one.

## Regressions caught in CI

### R-001 · [example shape, fill with real catch]
**Date:** TBD
**What happened:** TBD
**Detection:** TBD
**Mitigation:** TBD
**Lesson:** TBD
