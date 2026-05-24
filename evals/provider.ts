// Promptfoo custom function provider for cs2-backoffice-agent eval.
//
// Uses dependency injection to replace the live cs1 RAG call with a
// fixture-based mock. The agent code itself is unchanged -- no env var
// fallbacks in production paths. This is the explicit test-double path.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Load env so dotenv-injected keys work when running via promptfoo
import { config as loadEnv } from 'dotenv';
loadEnv({ path: join(process.cwd(), '.env.local') });
loadEnv({ path: join(process.cwd(), '.env') });

import type { QueryRequest, QueryResponse } from '../src/types/cs1-api';
import { createAgent } from '../src/lib/agent';
import type { AgentStateType } from '../src/lib/agent';

const ROOT = process.cwd();

// Email IDs whose subject matter is outside the labor corpus.
// Mock rag returns a refusal for these.
const REFUSAL_EMAIL_IDS = new Set(['email_011', 'email_020']);

function loadFixture(): { answer: QueryResponse; refusal: QueryResponse } {
  const raw = readFileSync(join(ROOT, 'data', 'cs1-fixture.json'), 'utf-8');
  return JSON.parse(raw) as { answer: QueryResponse; refusal: QueryResponse };
}

function loadEmail(emailId: string): {
  id: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  received_at: string;
} {
  const lines = readFileSync(join(ROOT, 'data', 'seed-inbox.jsonl'), 'utf-8').trim().split('\n');
  const emails = lines.map((l) => JSON.parse(l));
  const email = emails.find((e: { id: string }) => e.id === emailId);
  if (!email) throw new Error(`Email ${emailId} not found in seed-inbox.jsonl`);
  return email;
}

interface ScenarioVars {
  input_email_id: string;
  expected_tool_calls: string[];
  expected_final_state: string;
  escalation_expected: boolean;
  must_contain: string[];
}

interface GraphInterruptError {
  name: string;
  interrupts?: unknown[];
}

function isGraphInterrupt(err: unknown): err is GraphInterruptError {
  return (
    typeof err === 'object' &&
    err !== null &&
    ('name' in err) &&
    (
      (err as GraphInterruptError).name === 'GraphInterrupt' ||
      Array.isArray((err as GraphInterruptError).interrupts)
    )
  );
}

// Promptfoo requires a class with callApi method when using file:// provider.
export default class AgentProvider {
  id(): string {
    return 'cs2-agent-provider';
  }

  async callApi(prompt: string, context: { vars: ScenarioVars }) {
    const { input_email_id, expected_tool_calls, expected_final_state, escalation_expected } =
      context.vars;

    const fixture = loadFixture();
    const email = loadEmail(input_email_id);

    // Build a mock rag function keyed on this scenario's email_id
    const mockRagFn = async (_req: QueryRequest): Promise<QueryResponse> => {
      return REFUSAL_EMAIL_IDS.has(input_email_id) ? fixture.refusal : fixture.answer;
    };

    const agent = createAgent({ ragFn: mockRagFn });
    const threadId = `eval_${input_email_id}_${Date.now()}`;

    const initialState = {
      email_id: email.id,
      email_from: email.from,
      email_subject: email.subject,
      email_body: email.body,
      received_at: email.received_at,
      task_type: '',
      rag_query: '',
      rag_response: null,
      escalation_reason: null,
      draft_body: '',
      draft_citations: [],
      task_state: 'draft' as const,
      approval: null,
      message_id: null,
      event_id: null,
      tool_calls: [],
    };

    const startMs = Date.now();
    let finalState: AgentStateType;

    try {
      finalState = await agent.invoke(initialState, {
        configurable: { thread_id: threadId },
      });
    } catch (err) {
      // LangGraph raises GraphInterrupt when awaiting_approval node fires interrupt().
      // Retrieve the saved checkpoint state at that point.
      if (isGraphInterrupt(err)) {
        const saved = await agent.getState({ configurable: { thread_id: threadId } });
        finalState = saved.values as AgentStateType;
      } else {
        throw err;
      }
    }
    const latencyMs = Date.now() - startMs;

    const actualToolCalls: string[] = (finalState.tool_calls ?? []).map(
      (tc: { tool_name: string }) => tc.tool_name
    );

    // Build output object the scorer reads via context.providerResponse.metadata
    return {
      output: JSON.stringify({
        task_state: finalState.task_state,
        draft_body: finalState.draft_body ?? '',
        escalation_reason: finalState.escalation_reason,
        tool_calls: actualToolCalls,
        latency_ms: latencyMs,
      }),
      metadata: {
        task_state: finalState.task_state,
        draft_body: finalState.draft_body ?? '',
        escalation_reason: finalState.escalation_reason,
        actual_tool_calls: actualToolCalls,
        expected_tool_calls,
        expected_final_state,
        escalation_expected,
        latency_ms: latencyMs,
      },
    };
  }
}
