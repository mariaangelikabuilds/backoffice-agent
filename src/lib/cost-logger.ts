import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface CostEntry {
  ts: string;
  phase: string;
  tool: string;
  model: string | null;
  call_tokens_in: number | null;
  call_tokens_out: number | null;
  cost_usd: number;
  trace_id: string | null;
}

const LOG_PATH = join(process.cwd(), 'logs', 'cost.jsonl');

export function logCost(entry: CostEntry): void {
  mkdirSync(join(process.cwd(), 'logs'), { recursive: true });
  appendFileSync(LOG_PATH, JSON.stringify(entry) + '\n');
}
