# backoffice-agent -- building a human-in-the-loop email agent for a solo CPA

A long-form writeup. The repo is the artifact; this is the story behind it.

> Status: Phase 1 skeleton. Fill `[TBD]` blocks as Phase 2 produces real numbers and surfaces real failures. Do not publish until every `[TBD]` is resolved.

---

## TL;DR

[TBD -- example shape: "Built a multi-step agent that triages a solo CPA's inbox, retrieves grounded policy from labor.ph (cs1), drafts replies with inline citations, and holds every draft in a human-approval queue before sending. Scenario pass rate [X]%, tool-call success rate [Y]%, P50 turn latency [Z]s on 10 labelled task scenarios. The agent never sends without an explicit human approval token -- the server enforces this, not the UI."]

---

## The gap I closed

M. Cruz runs a sole-proprietorship accounting practice in Makati: 12 staff, 24 active client engagements, registered under her own CPA license. She receives around 30 client emails per day. Most ask about BIR deadlines, contract clauses, DOLE compliance, or the same handful of payroll questions her clients have been asking for years.

The bottleneck is not answering -- she knows the answers. The bottleneck is the 2 hours per day it takes to draft replies that cite the right section of the right issuance, in the right tone for each client. She cannot delegate this to staff: the practice's credibility depends on accurate policy citation, and a wrong reference in a client reply is a liability, not just an inconvenience.

The existing category of auto-reply tools does not solve her problem. Generic AI assistants hallucinate BIR RMC numbers. Template-based tools cannot cite specific policy sections. An agent that retrieves grounded text from a real corpus, drafts a reply, and then waits for her approval closes all three gaps.

Three sentences here about what M. Cruz currently does instead:

[TBD -- pull from the seed inbox generation pass. What email patterns show up most? What do they reveal about her actual time cost?]

---

## What I caught and fixed

[REQUIRES REAL BUG. Do not fabricate. If nothing surfaced by end of Phase 2, mark this feature passed with notes.]

---

## Architecture in four decisions

Each decision is in `DECISIONS.md` with the full rationale. Here, the narrative.

### LangGraph over a hand-rolled tool loop

The approval gate is the constraint that makes a hand-rolled loop expensive. The agent needs to pause mid-run, serialize its full state (the email, the retrieved citations, the drafted reply, the pending approval), wait an indeterminate amount of time for a human, then resume from exactly where it left off.

LangGraph's `MemorySaver` checkpointer handles this natively. Every state transition is persisted to a backend store keyed by `thread_id`. When the human posts an approval decision, the graph resumes from the checkpoint without reconstructing state from scratch. Implementing this in a hand-rolled loop means writing a bespoke serializer and a resume-from-checkpoint path -- both of which become the project, rather than staying infrastructure.

The conditional edges for approve/reject are the second payoff. The graph's edge function sees the full state and routes to `send` or `revise` based on the approval decision. In a hand-rolled loop, this is an `if` chain that grows every time a new branch appears (appeal, escalate, archive). The graph keeps branching logic explicit and testable.

See `DECISIONS.md` D-001 for the full rationale.

### cs1 as a retrieval tool, not a replicated corpus

The agent does not maintain its own copy of Philippine labor law. It calls cs1's `/api/query` endpoint at retrieval time. This means every answer cs2 drafts is grounded in the same corpus that cs1 maintains, reranks, and evaluates nightly.

The contract is vendored at `src/types/cs1-api.ts` (see `DECISIONS.md` D-002). If cs1 refuses a query (cosine distance above threshold), the agent does not draft a reply -- it escalates to the human with the refusal message. The agent cannot invent citations.

The RAG tool returns cs1's `QueryResponse`. If `isRefusal(response)` is true, the agent routes to `awaiting_approval` with a note: "cs1 could not retrieve a grounded answer for this question." The human decides whether to answer from knowledge not in the corpus.

Cross-reference: `../cs1-labor-ph/API_CONTRACT.md`, vendored to `src/types/cs1-api.ts` (v1 contract, vendored 2026-05-24).

### Stubs before OAuth

The Gmail and Calendar tools are stubs in Phase 1. `gmail.send(draft)` writes a JSON line to `data/sent-stub.jsonl` and returns a fake `message_id`. `calendar.proposeSlot()` returns a fixture slot. No OAuth flow, no `googleapis` import.

This lets the full approval loop -- classify, retrieve, draft, await approval, send -- run end-to-end against real LangGraph state transitions without blocking on Google's OAuth consent screen setup. The stubs are drop-in replacements for the real APIs; the agent state machine cannot tell the difference.

See `DECISIONS.md` D-006 (read-only Gmail before write).

### Server-enforced approval gate

The approval gate lives at the API layer, not the UI. The `/api/tasks/[id]/approve` endpoint checks for a signed approval token before routing the graph to `send`. The UI button calls this endpoint; it cannot fake the token.

This is the detail that makes the approval trail credible in the writeup. "The UI has an approve button" is a vibe. "The server refuses to send without an approval token" is an architectural commitment. The audit log in `data/audit.jsonl` (cs3) records every approval decision with `decided_by`, `decided_at`, and `rationale`.

See `DECISIONS.md` D-005.

---

## The eval methodology

10 labelled task scenarios in `evals/scenarios.jsonl`. Composed to cover the agent's behavior surface:

- 4 scenarios: classify and draft a reply (happy path)
- 2 scenarios: classify, retrieve, hit cs1 refusal, escalate to human
- 2 scenarios: classify and propose a calendar slot
- 1 scenario: classify as spam and reject without drafting
- 1 scenario: classify as urgent escalation (no draft, immediate human handoff)

Each scenario has: `input_email`, `expected_tool_calls` (ordered), `expected_final_state`, optional `must_contain` on the draft body.

Eval is via Promptfoo, adapted from cs1's config. The custom scorer checks that the actual tool-call sequence matches `expected_tool_calls` and that the agent's terminal node matches `expected_final_state`.

Faithfulness rubric (delegated to cs1 + cs4): cs2 does not re-implement faithfulness scoring. The agent's citation correctness is gated by cs1's retrieval quality and cs4's nightly eval against the full corpus.

---

## The numbers

[TBD -- fill from Phase 2 eval run. Metrics to populate:]

| Metric | Value | Threshold | Status |
|--------|-------|-----------|--------|
| Scenario pass rate | [TBD] | -- | -- |
| Tool-call accuracy | [TBD] | -- | -- |
| Escalation rate (cs1 refusal path) | [TBD] | 100% on 2 scenarios | -- |
| P50 turn latency | [TBD] | <=2.0s | -- |
| P95 turn latency | [TBD] | -- | informational |
| Cost per task | [TBD] | -- | informational |
| Approval rate (no edit on labelled set) | [TBD] | >=75% | -- |

---

## What I'd do differently

[TBD -- fill from Phase 2 build experience. Example seeds:]

- [TBD -- stubbing Gmail first was the right call, or was it a mistake?]
- [TBD -- did the scenario count (10) hit the right coverage, or did it miss a behavior class?]
- [TBD -- LangGraph's MemorySaver is fine at portfolio scale. What would production require?]

---

## Stack

- **Agent framework:** LangGraph with MemorySaver checkpointer
- **LLM:** Claude Sonnet 4.6 (temperature: 0, per cs1's eval-driven dev rule)
- **Backend:** Next.js 16.2.6 App Router, TypeScript 5.x, Node 20 LTS
- **Database:** Neon Postgres (task state, draft history, approval log)
- **Tools:** RAG (cs1 `/api/query`), Gmail stub (Phase 1), Calendar stub (Phase 1)
- **Approval gate:** Server-enforced via approval token; client cannot bypass
- **Eval:** Promptfoo, adapted from cs1's config
- **CI:** GitHub Actions
- **Hosting:** Vercel

---

## Cross-references in this sprint

- **cs1-labor-ph** is the retrieval layer. cs2 calls it via the contract at `../cs1-labor-ph/API_CONTRACT.md` (v1 contract, vendored to `src/types/cs1-api.ts`). Without a grounded retrieval result, the agent escalates rather than drafts.
- **cs3-voice-agent** wraps cs2's brain with a voice + browser layer. cs3's `agent-bridge.ts` invokes cs2's agent and passes the transcribed text as the inbound email body.
- **cs4-evals** runs cs2's scenario set nightly and scores tool-call accuracy and final-state match.
- **cs5-design-system** renders the task-queue approval UI. cs2's `ApprovalGate` type (see `src/types/agent.ts`) is the contract cs5's queue component reads.
