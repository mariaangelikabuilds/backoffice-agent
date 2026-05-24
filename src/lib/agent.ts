import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });

import {
  Annotation,
  END,
  MemorySaver,
  START,
  StateGraph,
  interrupt,
} from '@langchain/langgraph';
import Anthropic from '@anthropic-ai/sdk';
import type { QueryRequest, QueryResponse, Citation } from '../types/cs1-api';
import { isRefusal } from '../types/cs1-api';
import type { ApprovalGate, TaskState, ToolCall } from '../types/agent';
import { queryRag } from './tools/rag';
import { sendGmail } from './tools/gmail';
import { proposeCalendarSlot } from './tools/calendar';
import { logCost } from './cost-logger';

const MODEL = 'claude-sonnet-4-6';
const TEMPERATURE = 0;

// ---------------------------------------------------------------------------
// State definition
// ---------------------------------------------------------------------------

const AgentState = Annotation.Root({
  email_id: Annotation<string>(),
  email_from: Annotation<string>(),
  email_subject: Annotation<string>(),
  email_body: Annotation<string>(),
  received_at: Annotation<string>(),
  task_type: Annotation<string>(),
  rag_query: Annotation<string>(),
  rag_response: Annotation<QueryResponse | null>(),
  escalation_reason: Annotation<string | null>(),
  draft_body: Annotation<string>(),
  draft_citations: Annotation<Citation[]>(),
  task_state: Annotation<TaskState>(),
  approval: Annotation<ApprovalGate | null>(),
  message_id: Annotation<string | null>(),
  event_id: Annotation<string | null>(),
  tool_calls: Annotation<ToolCall[]>({
    reducer: (existing: ToolCall[], incoming: ToolCall[]) => [...existing, ...incoming],
    default: () => [],
  }),
});

type State = typeof AgentState.State;

// ---------------------------------------------------------------------------
// Injection point for testing
// ---------------------------------------------------------------------------

export type RagFn = (request: QueryRequest) => Promise<QueryResponse>;

export interface AgentTools {
  ragFn?: RagFn;
}

// ---------------------------------------------------------------------------
// Node helpers
// ---------------------------------------------------------------------------

function anthropicClient() {
  return new Anthropic();
}

function formatRagContext(response: QueryResponse): string {
  if (isRefusal(response)) return '';
  return response.citations
    .map((c, i) => `[${i + 1}] ${c.label} — ${c.excerpt}`)
    .join('\n');
}

// ---------------------------------------------------------------------------
// Nodes
// ---------------------------------------------------------------------------

async function classifyTaskNode(state: State): Promise<Partial<State>> {
  const client = anthropicClient();
  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: 50,
    temperature: TEMPERATURE,
    system:
      'You are a triage assistant for M. Cruz, a sole-proprietor CPA in Manila. ' +
      'Classify the incoming email into exactly one of these categories:\n\n' +
      '  calendar - The sender is requesting a meeting, appointment, or schedule slot. ' +
      'Look for phrases like "meet this week", "can we schedule", "are you free", "30 mins".\n' +
      '  spam - Unsolicited marketing, promotions, or unrelated commercial messages.\n' +
      '  urgent_escalation - A true operational crisis requiring M. Cruz\'s immediate personal ' +
      'intervention: a BIR audit letter or assessment, an angry client threatening action, an ' +
      'internal staff escalation about a practice error. An email with "Urgent:" in the subject ' +
      'is NOT urgent_escalation unless it describes an active crisis or requires a callback today.\n' +
      '  reply_needed - All other client questions: labor law, BIR compliance, tax computations, ' +
      'invoices, and general accounting advice. This is the default for any client question ' +
      'regardless of whether the sender marks it as urgent.\n\n' +
      'Reply with exactly one word: reply_needed | calendar | spam | urgent_escalation',
    messages: [
      {
        role: 'user',
        content:
          `From: ${state.email_from}\n` +
          `Subject: ${state.email_subject}\n` +
          `Body:\n${state.email_body.slice(0, 800)}`,
      },
    ],
  });
  const raw = (msg.content[0] as { type: string; text: string }).text.trim().toLowerCase();
  const valid = ['reply_needed', 'calendar', 'spam', 'urgent_escalation'];
  const task_type = valid.find((t) => raw.includes(t)) ?? 'reply_needed';

  logCost({
    ts: new Date().toISOString(),
    phase: '2',
    tool: 'classify',
    model: MODEL,
    call_tokens_in: msg.usage.input_tokens,
    call_tokens_out: msg.usage.output_tokens,
    cost_usd: (msg.usage.input_tokens * 3 + msg.usage.output_tokens * 15) / 1_000_000,
    trace_id: null,
  });

  return { task_type };
}

async function fetchContextNode(state: State, ragFn: RagFn): Promise<Partial<State>> {
  const ragQuery = `${state.email_subject}: ${state.email_body.slice(0, 400)}`;
  const request: QueryRequest = {
    query: ragQuery,
    bypass_cache: false,
  };

  const startMs = Date.now();
  const ragResponse = await ragFn(request);
  const latencyMs = Date.now() - startMs;

  const toolCallRecord: ToolCall = {
    tool_name: 'rag',
    input: { query: ragQuery },
    output: ragResponse,
    called_at: new Date(Date.now() - latencyMs).toISOString(),
  };

  if (isRefusal(ragResponse)) {
    return {
      rag_query: ragQuery,
      rag_response: ragResponse,
      escalation_reason: `cs1 could not retrieve a grounded answer: ${ragResponse.refusal.message}`,
      task_state: 'awaiting_approval',
      tool_calls: [toolCallRecord],
    };
  }

  return {
    rag_query: ragQuery,
    rag_response: ragResponse,
    draft_citations: ragResponse.citations,
    tool_calls: [toolCallRecord],
  };
}

async function draftReplyNode(state: State): Promise<Partial<State>> {
  const client = anthropicClient();
  const context = state.rag_response ? formatRagContext(state.rag_response) : '';
  const startMs = Date.now();
  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: 1200,
    temperature: TEMPERATURE,
    system:
      'You draft professional email replies for M. Cruz, a CPA in Manila. ' +
      'Use inline citations like [1] for every legal or policy claim. ' +
      'Never invent a citation not provided in the context. ' +
      'Be concise, authoritative, and courteous. ' +
      'Do not start with "I hope this email finds you well" or similar filler.',
    messages: [
      {
        role: 'user',
        content:
          `Draft a reply to this client email.\n\n` +
          `From: ${state.email_from}\n` +
          `Subject: ${state.email_subject}\n` +
          `Body:\n${state.email_body}\n\n` +
          `Relevant law and policy:\n${context || '(no grounded context — do not make legal claims)'}`,
      },
    ],
  });
  const latencyMs = Date.now() - startMs;
  const draft_body = (msg.content[0] as { type: string; text: string }).text;

  logCost({
    ts: new Date().toISOString(),
    phase: '2',
    tool: 'draft',
    model: MODEL,
    call_tokens_in: msg.usage.input_tokens,
    call_tokens_out: msg.usage.output_tokens,
    cost_usd: (msg.usage.input_tokens * 3 + msg.usage.output_tokens * 15) / 1_000_000,
    trace_id: null,
  });

  return { draft_body, task_state: 'awaiting_approval' };
}

async function awaitingApprovalNode(state: State): Promise<Partial<State>> {
  const decision = interrupt({
    draft_body: state.draft_body,
    draft_citations: state.draft_citations,
    escalation_reason: state.escalation_reason,
    task_type: state.task_type,
  }) as ApprovalGate;
  return {
    approval: decision,
    task_state: decision.decision === 'approved' ? 'approved' : 'rejected',
  };
}

async function sendReplyNode(state: State): Promise<Partial<State>> {
  const citations = (state.draft_citations ?? []).map((c: Citation) => ({
    label: c.label,
    source_url: c.source_url,
  }));
  const result = await sendGmail({
    to: state.email_from,
    subject: `Re: ${state.email_subject}`,
    body: state.draft_body,
    citations,
  });

  const toolCallRecord: ToolCall = {
    tool_name: 'gmail',
    input: {
      draft_id: `draft_${state.email_id}`,
      to: state.email_from,
      subject: `Re: ${state.email_subject}`,
      body: state.draft_body,
    },
    output: { message_id: result.message_id },
    called_at: new Date().toISOString(),
  };

  return { message_id: result.message_id, task_state: 'sent', tool_calls: [toolCallRecord] };
}

async function proposeSlotNode(state: State): Promise<Partial<State>> {
  const result = await proposeCalendarSlot({
    summary: state.email_subject,
    attendees: [state.email_from],
  });

  const toolCallRecord: ToolCall = {
    tool_name: 'calendar',
    input: {
      summary: state.email_subject,
      attendees: [state.email_from],
      proposed_at: new Date().toISOString(),
    },
    output: { event_id: result.event_id, slot: result.slot },
    called_at: new Date().toISOString(),
  };

  return {
    event_id: result.event_id,
    task_state: 'awaiting_approval',
    draft_body: `Proposed meeting slot: ${result.slot}`,
    tool_calls: [toolCallRecord],
  };
}

async function rejectSpamNode(_state: State): Promise<Partial<State>> {
  return { task_state: 'failed' };
}

async function escalateHumanNode(state: State): Promise<Partial<State>> {
  const reason =
    state.escalation_reason ??
    'Classified as urgent — requires direct attention from M. Cruz';
  return { escalation_reason: reason, task_state: 'awaiting_approval' };
}

// ---------------------------------------------------------------------------
// Routing functions
// ---------------------------------------------------------------------------

function routeAfterClassify(state: State): string {
  switch (state.task_type) {
    case 'calendar':
      return 'propose_slot';
    case 'spam':
      return 'reject_spam';
    case 'urgent_escalation':
      return 'escalate_human';
    default:
      return 'fetch_context';
  }
}

function routeAfterFetchContext(state: State): string {
  if (state.task_state === 'awaiting_approval') {
    // cs1 refused — go straight to awaiting_approval gate
    return 'awaiting_approval';
  }
  return 'draft_reply';
}

function routeAfterApproval(state: State): string {
  if (state.task_state === 'approved') return 'send_reply';
  if (state.task_state === 'rejected') return 'draft_reply';
  return END;
}

// ---------------------------------------------------------------------------
// Graph factory
// ---------------------------------------------------------------------------

export function createAgent(tools?: AgentTools) {
  const resolvedRagFn: RagFn = tools?.ragFn ?? queryRag;

  const checkpointer = new MemorySaver();

  // LangGraph 1.x uses a fluent builder: each addNode/addEdge returns the graph
  // with updated type information. Chain all calls before compile().
  return new StateGraph(AgentState)
    .addNode('classify_task', classifyTaskNode)
    .addNode('fetch_context', (state: State) => fetchContextNode(state, resolvedRagFn))
    .addNode('draft_reply', draftReplyNode)
    .addNode('awaiting_approval', awaitingApprovalNode)
    .addNode('send_reply', sendReplyNode)
    .addNode('propose_slot', proposeSlotNode)
    .addNode('reject_spam', rejectSpamNode)
    .addNode('escalate_human', escalateHumanNode)
    .addEdge(START, 'classify_task')
    .addConditionalEdges('classify_task', routeAfterClassify, {
      fetch_context: 'fetch_context',
      propose_slot: 'propose_slot',
      reject_spam: 'reject_spam',
      escalate_human: 'escalate_human',
    })
    .addConditionalEdges('fetch_context', routeAfterFetchContext, {
      awaiting_approval: 'awaiting_approval',
      draft_reply: 'draft_reply',
    })
    .addEdge('draft_reply', 'awaiting_approval')
    .addConditionalEdges('awaiting_approval', routeAfterApproval, {
      send_reply: 'send_reply',
      draft_reply: 'draft_reply',
      [END]: END,
    })
    .addEdge('send_reply', END)
    .addEdge('propose_slot', END)
    .addEdge('reject_spam', END)
    .addEdge('escalate_human', END)
    .compile({ checkpointer });
}

// ---------------------------------------------------------------------------
// Public types for the compiled agent
// ---------------------------------------------------------------------------

export type AgentStateType = typeof AgentState.State;
export type CompiledAgent = ReturnType<typeof createAgent>;
