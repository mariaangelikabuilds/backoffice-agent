import type { QueryRequest, QueryResponse } from '../../types/cs1-api';
import { logCost } from '../cost-logger';

export class RagNetworkError extends Error {
  readonly cause: unknown;
  constructor(message: string, cause: unknown) {
    super(message);
    this.name = 'RagNetworkError';
    this.cause = cause;
  }
}

async function attemptFetch(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      return await fetch(url, init);
    } catch (err) {
      if (attempt === 1) throw new RagNetworkError('cs1 query failed after 1 retry', err);
    }
  }
  // Unreachable but satisfies the control-flow exhaustion check.
  throw new RagNetworkError('cs1 query failed', null);
}

export async function queryRag(request: QueryRequest): Promise<QueryResponse> {
  const baseUrl = process.env.CS1_API_URL;
  if (!baseUrl) {
    throw new RagNetworkError(
      'CS1_API_URL is not set — set it to the running cs1-labor-ph instance URL',
      null
    );
  }

  const rawResp = await attemptFetch(`${baseUrl}/api/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });

  const payload = (await rawResp.json()) as QueryResponse;

  logCost({
    ts: new Date().toISOString(),
    phase: '2',
    tool: 'rag',
    model: null,
    call_tokens_in: payload.usage?.prompt_tokens ?? null,
    call_tokens_out: payload.usage?.completion_tokens ?? null,
    cost_usd: payload.cost_usd ?? 0,
    trace_id: payload.trace_id ?? null,
  });

  return payload;
}
