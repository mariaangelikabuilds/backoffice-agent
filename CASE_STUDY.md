# backoffice-agent -- building a human-in-the-loop email agent for a solo CPA

A long-form writeup. The repo is the artifact; this is the story behind it.

---

## TL;DR

Built a multi-step LangGraph agent that triages a solo CPA's inbox, retrieves grounded labor-law policy from cs1, drafts replies with inline citations, and holds every draft in a human-approval queue before sending. 10/10 on the 10-scenario eval set, tool-call accuracy 100%, cs1 refusal escalation 2/2. P50 turn latency 1.9s (mock rag; live cs1 adds a network round-trip). The agent never sends without an explicit human approval token -- the server enforces this, not the UI.

---

## The gap I closed

M. Cruz runs a sole-proprietorship accounting practice in Makati: 12 staff, 24 active client engagements, registered under her own CPA license. She receives around 30 client emails per day. Most ask about BIR deadlines, contract clauses, DOLE compliance, or the same handful of payroll questions her clients have been asking for years.

The bottleneck is not answering -- she knows the answers. The bottleneck is the 2 hours per day it takes to draft replies that cite the right section of the right issuance, in the right tone for each client. She cannot delegate this to staff: the practice's credibility depends on accurate policy citation, and a wrong reference in a client reply is a liability, not just an inconvenience.

The existing category of auto-reply tools does not solve her problem. Generic AI assistants hallucinate BIR RMC numbers. Template-based tools cannot cite specific policy sections. An agent that retrieves grounded text from a real corpus, drafts a reply, and then waits for her approval closes all three gaps.

Three patterns dominate her inbox: entitlement questions (maternity pay, separation pay, overtime differentials), BIR compliance questions tied to filing deadlines, and invoice disputes that need a policy citation to close. About one in three arrives with "Urgent" in the subject -- usually a routine question the client is anxious about, not an operational crisis. One in ten is a genuine emergency requiring her personal response the same day: a BIR Letter of Authority, a client threatening to escalate, a staff error she has to own.

---

## What I caught and fixed

### Bug 1: Promptfoo arrays in `vars` create a test matrix, not a list

The first eval run returned 22 results for 10 scenarios. No error, no obvious signal -- promptfoo treated them as individual tests and reported them cleanly.

The reproducer: scenarios sc-007 and sc-008 (calendar-slot requests) had `must_contain: ["slot","Monday","Tuesday","Wednesday","Thursday","Friday"]` in the vars block. Promptfoo treats any array in `vars` as a test matrix: each item becomes a separate test run. Six items times two scenarios equals twelve extra runs. The 22 total was 10 real scenarios plus 12 permutations of "does the draft contain a single weekday name?"

The false path: the 22-result count looked like multiple assertion results per scenario, which is normal for some scorer configurations. It took re-reading the promptfoo docs on vars to see the matrix behavior.

The fix: move `must_contain` to `metadata` (where scorers already read from `context.test.metadata`) and collapse the assertion to `["slot"]` -- only one word appears in the draft body regardless of which day the fixture returns.

Lesson: arrays go in `metadata`, scalars go in `vars`. This is documented in cs1's R-001-adjacent lesson and was already in load-scenarios.js's header comment. The mistake was adding list values directly in scenarios.jsonl instead of routing them through the loader.

Cross-reference: see `DECISIONS.md` D-009 and `evals/load-scenarios.js` header.

### Bug 2: classifyTaskNode logged every classify call as a rag ToolCall

sc-009 (spam, expected_tool_calls: []) and sc-010 (urgent, expected_tool_calls: []) both failed with the scorer reporting `expected [], got ["rag"]`.

The reproducer: the original `classifyTaskNode` accumulated a `ToolCall` record with `tool_name: "rag"` for every email it classified. The call was to Anthropic for email triage, not to cs1 at all, but the record used the wrong name and was written before any routing decision. For spam and urgent emails, the agent routes directly to `reject_spam` or `escalate_human` after classify -- the rag tool is never invoked. But the fake record was already in `tool_calls` by then.

The false path: the first diagnosis checked the router logic (`routeAfterClassify`). The spam and escalation branches were correct -- they never called `fetch_context`. The bug was upstream in `classifyTaskNode` itself.

The fix: remove the ToolCall record from `classifyTaskNode` entirely. The Anthropic classify call is infrastructure, not a user-facing tool invocation. Cost is logged separately to `logs/cost.jsonl`. The `tool_calls` field now only accumulates records from `fetch_context`, `send_reply`, and `propose_slot` -- the three actual tools.

Cross-reference: see `DECISIONS.md` R-002.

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

Numbers from the Phase 2 eval run (`npm run eval`, 10 scenarios, fixture-based mock rag via dependency injection). See `autonomous/logs/phase_2_eval_run2.log` for the raw output.

| Metric | Value | Threshold | Status |
|--------|-------|-----------|--------|
| Scenario pass rate | 10 / 10 (100%) | -- | pass |
| Tool-call accuracy | 10 / 10 (100%) | -- | pass |
| Escalation rate (cs1 refusal path) | 2 / 2 (100%) | 100% on 2 scenarios | pass |
| P50 turn latency (mock rag) | 1.9s | <=2.0s | pass |
| P95 turn latency (mock rag) | 29.1s | -- | informational |
| Cost per reply task (classify + draft) | ~$0.012 | -- | informational |
| Cost per task (all types, average) | ~$0.006 | -- | informational |
| Approval rate (no edit on labelled set) | [eval did not measure] | >=75% | -- |

Note on latency: both P50 and P95 are measured with a fixture-based mock rag that returns instantly. Production calls to a live cs1 endpoint add a network round-trip. The P95 of 29.1s is driven by the Anthropic draft call on complex labor queries, not the mock rag.

---

## What I'd do differently

**Stubbing Gmail first was the right call.** The OAuth consent screen for Gmail requires a verified app or developer-mode registration. That alone can block a build session. The stubs let the full state machine -- classify, retrieve, draft, await_approval, send -- run on the first try without touching a browser or Google console. The cost: the test double is in the eval provider, not an integration test. The stubs will need swapping when cs3 wires the real send path.

**10 scenarios cover the five behavior classes but each class has 1-4 examples.** One gap: email chains. A forwarded message with a question buried in quoted text is a realistic M. Cruz input that the classifier currently misses -- it sees only the top-level body. The triage node would need to extract the relevant passage before classifying. That was out of scope for Phase 2 but would be the first addition to the scenario set.

**LangGraph MemorySaver checkpoints in process memory.** At portfolio scale (eval runs, a single demo) that is fine. A production deployment with concurrent approval queues would need the LangGraph Postgres checkpointer to survive process restarts between the classify/draft step and the human review step. The state machine code is unchanged; only the checkpointer constructor swaps.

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
