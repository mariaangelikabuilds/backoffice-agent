# cs2-backoffice-agent — CLAUDE.md

Inherits all rules from `..\CLAUDE.md`. Case-study-specific layer below.

## What this repo is

Multi-step agent for a fictional but credible Filipino solo professional (M. Cruz, solo CPA in Makati). Triages incoming client emails, drafts replies grounded in cs1's RAG, schedules calendar follow-ups, never sends anything without explicit human approval.

Public-facing as a case study writeup. The repo is open-source but the heat is the long-form narrative, not the launch tweet.

## Customer persona (the FDE narrative element)

M. Cruz, 38, sole proprietor accounting practice, 24 active clients, 12-person finance practice in Makati. Receives ~30 client emails per day. Pain: every email needs a grounded answer (BIR deadline, RMC reference, contract clause) and personalized tone. Spends 2 hours daily on email triage. Cannot delegate because she does not trust auto-replies to cite policy correctly.

This persona is fictional but the pain is real and verifiable. Document it explicitly in the case study; it is the "translating a non-technical problem into a working system" signal hiring loops screen for.

## Stack (inherits root, overrides noted)

| Layer | Choice | Reason |
|-------|--------|--------|
| Agent framework | LangGraph state machine | retries, memory, branching, all the production agent patterns in one library |
| Memory | LangGraph MemorySaver checkpointer | thread-scoped conversation memory |
| Tools | RAG (cs1 internal API), Google Calendar API, Gmail API (read-only first), draft writer | minimal tool surface to start; expand only if a real persona need surfaces |
| Approval gate | inline UI in cs5's frontend, server enforces no send without explicit POST | hard gate at the API layer, not just the UI |
| Eval | LangGraph state-trace assertions + Promptfoo on output text | structural + textual evals |

## Data sources

Sample data, not real users. Two acceptable sources:

1. **Enron Email Dataset** (public domain, 500K real corporate emails) — filtered to a synthetic "M. Cruz inbox" of 200 messages reshaped for the accounting context.
2. **Gretel synthetic generation** (free tier) — generate 200 fake client emails matched to the persona.

Either way, store as `data/inbox.jsonl` with realistic timestamps and reply chains. Fake CRM (clients, contracts, deadlines) seeded by a 50-line Node script into Postgres.

## Eval thresholds

- Tool-call success rate: ≥ 92% (calls return without retry-loop)
- P50 turn latency (full draft generated): ≤ 2.0s
- Approval rate (% drafts user accepts without edit on the labelled set): ≥ 75%
- Refusal correctness: 100% on the 20-query out-of-policy subset (agent must refuse, not draft)
- Faithfulness of cited policy: ≥ 0.87 (delegated to cs1 + cs4)

## What ships in W4 (alongside cs3)

- Public GitHub repo with `docker compose up`
- Long-form case study writeup (the M. Cruz narrative arc — pain, system architecture, eval suite, what failed in iteration 2, what was fixed, business outcome estimate)
- 90-second Loom of one full task: email in → draft generated → human approves → reply sent → calendar follow-up scheduled
- DECISIONS.md
- Cross-link to cs3 repo (cs3 wraps this brain)

## Launch positioning

Not a viral candidate. Case study reach is via:
- LinkedIn long-form post linking to the writeup
- Cross-link from cs1 and cs3 repos
- Reference in cs5 (rendered UI)
- Pasted in cover letters to FDE, Sur Global, DevRev applications

## Anti-patterns specific to this repo

- Do not skip the M. Cruz narrative. The persona is the case study; without it the repo reads as "yet another LangGraph demo."
- Do not let the agent send anything without explicit approval, even on internal test runs. The audit trail is part of the proof.
- Do not seed the inbox with samples that look obviously generated ("Dear M. Cruz, I am writing to inquire about..."). Mix tones, lengths, urgencies.

## Downstream dependencies

- cs3 wraps this brain with voice + browser layer
- cs4 evaluates this nightly
- cs5 renders the task-queue UI shown in the wireframe
