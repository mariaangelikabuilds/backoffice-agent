# backoffice-agent

A multi-step agent that triages a solo accountant's inbox and drafts grounded replies. Human approves before anything sends.

[case study writeup](./CASE_STUDY.md) · [decisions](./DECISIONS.md) · [demo Loom](#) (TBD)

## What it does

For one fictional Filipino CPA running a 24-client practice. Reads incoming client emails. Classifies them. Retrieves the relevant policy from labor.ph (cs1) and a private contract-clause corpus. Drafts a reply. Schedules a calendar follow-up if needed. Holds the draft in the queue until the human clicks approve.

## How to run

```
git clone https://github.com/[handle]/backoffice-agent
cd backoffice-agent
cp .env.example .env  # ANTHROPIC, GOOGLE_OAUTH, COHERE keys
docker compose up
npm run seed:inbox  # populates the sample inbox
```

Open http://localhost:3000/queue.

## What I learned

[fill from build — the actual interesting engineering decisions]

- Why LangGraph state machine vs. a hand-rolled tool loop
- The two real failure modes that surfaced in iteration 2
- How the approval gate works at the server layer, not the UI
- Why the agent refuses to schedule across timezones without confirmation

## The numbers

| Metric | Value |
|--------|-------|
| Tool-call success rate | TBD |
| P50 turn latency | TBD |
| Approval rate (no edit) | TBD |
| Refusal correctness | TBD |
| Cost per task | TBD |

## The persona

M. Cruz, solo CPA, Makati. Pain: 2 hours/day on email triage. Cannot delegate because trust + policy citation. Full narrative in [CASE_STUDY.md](./CASE_STUDY.md).

## Stack

LangGraph + Anthropic Claude Sonnet 4.6, Postgres for state + task queue, Next.js for the approval UI, Google Calendar + Gmail APIs, cs1's labor.ph as an internal RAG tool.

## License

[pick after review]
