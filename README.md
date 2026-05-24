# backoffice-agent

A multi-step LangGraph agent that triages a solo CPA's inbox, retrieves grounded policy from cs1, drafts replies with inline citations, and holds every draft in a human-approval queue. Nothing sends until the human posts an explicit approval token.

[case study writeup](./CASE_STUDY.md) | [decisions log](./DECISIONS.md)

---

## What it does

For M. Cruz, a sole-proprietor CPA in Makati managing 24 client engagements. Receives an inbound email, classifies it (reply needed, calendar request, spam, or urgent escalation), retrieves grounded labor-law or BIR policy from [cs1-labor-ph](../cs1-labor-ph), drafts a reply with inline citations, and pauses at an approval gate. The human approves or rejects. On approval, the Gmail stub logs the send and returns a message_id. On rejection, the agent re-drafts.

The approval gate is enforced at the server layer. The UI button calls `/api/tasks/[id]/approve`; the endpoint verifies the approval token before resuming the graph. The UI cannot fake the token.

10/10 on the 10-scenario eval set. Tool-call accuracy 100%. cs1 refusal escalation 2/2. P50 turn latency 1.9s (mock rag).

---

## How to run

**Requirements:** Node 20+, Postgres 16 (or Neon), a running cs1-labor-ph instance.

```bash
git clone https://github.com/[handle]/backoffice-agent
cd backoffice-agent
cp .env.example .env.local
# Fill in ANTHROPIC_API_KEY and CS1_API_URL -- see BYOK note below
npm install
npm run db:migrate
npm run seed:inbox   # generates data/seed-inbox.jsonl via Anthropic API
npm run dev
```

Open `http://localhost:3001/queue`.

**Run the eval suite:**

```bash
npm run eval
# Output to evals/reports/; raw log to autonomous/logs/phase_2_eval_run2.log
```

**BYOK:** Bring your own keys. Set in `.env.local` (gitignored):
- `ANTHROPIC_API_KEY` -- required for classify, draft, and inbox generation
- `CS1_API_URL` -- URL of a running cs1-labor-ph instance (e.g. `http://localhost:3000`)
- `DATABASE_URL` -- Neon or local Postgres connection string

No keys are bundled. No calls go through the maintainer's account.

---

## What I learned

The interesting engineering decisions, with full rationale in [CASE_STUDY.md](./CASE_STUDY.md) and [DECISIONS.md](./DECISIONS.md):

- LangGraph's MemorySaver checkpointer makes the approval gate natural: the graph serializes its full state at `awaiting_approval`, the human's POST resumes the same thread, no reconstruction logic.
- Dependency injection for the rag function (`createAgent({ ragFn })`) lets the eval suite run against a fixture without touching cs1, while keeping production code paths clean -- no env-var fallbacks that silently produce no-context drafts.
- Promptfoo arrays in `vars` create a test matrix, not a list. Arrays belong in `metadata`; scorers read via `context.test.metadata`. This bit me on the first eval run (22 results for 10 scenarios). Documented in DECISIONS.md D-009 and CASE_STUDY.md.
- The classifyTaskNode logged every Anthropic classify call as a rag ToolCall. Cost logging and tool-call tracing are separate concerns -- the bug caused spam and urgent scenarios to fail with `expected [], got ["rag"]`.

---

## Stack

LangGraph 1.3.2 with MemorySaver checkpointer, Anthropic Claude Sonnet 4.6 (temperature 0), Next.js 16 App Router, Postgres 16 (Neon), Promptfoo for evals. Gmail and Calendar are stubs in Phase 1 -- no OAuth, no `googleapis` import.

## License

MIT
