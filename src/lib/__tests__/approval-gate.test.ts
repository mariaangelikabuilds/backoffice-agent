// The two properties the graph exists for: it stops at the human gate before anything
// is sent, and it resumes from the checkpoint rather than starting the task over.
//
// The RAG call is stubbed on purpose. This is a test of the gate, not of retrieval,
// and wiring it to cs1 would make the result depend on that service being up.
//
// Run: npm run test:approval-gate
import 'dotenv/config';
import assert from 'node:assert/strict';
import { Command } from '@langchain/langgraph';
import { createAgent } from '../agent';

const STUB_ANSWER =
  'Under RA 11210 a covered female worker is entitled to 105 days of paid maternity leave.';

function agentWithStubRag() {
  return createAgent({
    ragFn: async () => ({
      answer: STUB_ANSWER,
      citations: [{ label: 'RA 11210, Sec. 3', snippet: '105 days with full pay' }],
      refused: false,
    }),
  } as never);
}

const inbox = {
  email_id: 'gate-test-1',
  email_from: 'hr@northwind.example',
  email_subject: 'Maternity leave entitlement',
  email_body:
    'One of our staff goes on maternity leave next month. How many days is she entitled to under the labor code?',
  received_at: new Date().toISOString(),
};

async function main() {
  const agent = agentWithStubRag();
  const thread = { configurable: { thread_id: `gate-test-${Date.now()}` } };

  await agent.invoke(inbox as never, thread);
  const paused = await agent.getState(thread);

  assert.deepEqual(paused.next, ['awaiting_approval'], 'the graph must stop at the human gate');
  assert.equal((paused.values as Record<string, unknown>).task_state, 'awaiting_approval');
  assert.ok((paused.values as Record<string, unknown>).draft_body, 'a draft is prepared before the gate');
  assert.notEqual(
    (paused.values as Record<string, unknown>).task_state,
    'sent',
    'nothing may be sent before a human decides',
  );

  await agent.invoke(new Command({ resume: { decision: 'approved', approver: 'angel' } }) as never, thread);
  const approved = await agent.getState(thread);

  assert.deepEqual(approved.next, [], 'the graph runs to completion after approval');
  assert.equal((approved.values as Record<string, unknown>).task_state, 'sent');

  // A rejection is the other half of the gate: it must not send, it must go back to
  // drafting. A gate that only handles yes is not a gate.
  const second = agentWithStubRag();
  const rejectThread = { configurable: { thread_id: `gate-test-reject-${Date.now()}` } };
  await second.invoke({ ...inbox, email_id: 'gate-test-2' } as never, rejectThread);
  await second.invoke(
    new Command({ resume: { decision: 'rejected', approver: 'angel', note: 'too formal' } }) as never,
    rejectThread,
  );
  const rejected = await second.getState(rejectThread);
  assert.notEqual(
    (rejected.values as Record<string, unknown>).task_state,
    'sent',
    'a rejected draft must never reach send',
  );

  console.log('approval gate: pauses before sending, resumes to sent on approval, never sends on rejection');
}

main().catch((failure) => {
  console.error(failure);
  process.exit(1);
});
