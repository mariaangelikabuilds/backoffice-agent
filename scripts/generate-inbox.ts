import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });

import Anthropic from '@anthropic-ai/sdk';
import { writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const MODEL = 'claude-sonnet-4-6';
const COST_CAP_USD = 0.50;

interface SeedEmail {
  id: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  received_at: string;
}

const SYSTEM_PROMPT = `You generate realistic client emails for a Filipino CPA practice.
The practice owner is Maria Cruz, a 38-year-old sole-proprietor CPA in Makati with 24 active clients.
Clients include SME owners, freelancers, and small businesses. They email about:
- BIR deadlines and penalties
- DOLE compliance (maternity leave, 13th month pay, overtime)
- SSS and PhilHealth remittances
- VAT and income tax questions
- Employment contracts and separation pay
- Meeting scheduling
- Vendor invoices for services rendered
- Internal escalations from staff
- Occasional spam

Write in natural Filipino professional English. Vary:
- Formality (some clients very formal, some casual)
- Length (50-300 words)
- Urgency (some panicked, some routine)
- Tone (frustrated, confused, polite, businesslike)

Do NOT start any email with "I hope this email finds you well."
Do NOT use "Dear Ms. Cruz" in every email — vary the salutation.
Make names, company names, and situations specific and varied.`;

const USER_PROMPT = `Generate exactly 20 client emails for M. Cruz's inbox.

Include these types:
- 7 emails asking HR/labor compliance questions (maternity leave, 13th month, OT pay, separation pay)
- 4 emails about BIR or tax deadlines
- 3 calendar/meeting requests
- 3 vendor invoices for accounting services
- 2 internal notes from staff about client escalations
- 1 spam (promoting an unrelated service)

Return a JSON array with exactly 20 objects. Each object:
{
  "id": "email_001" through "email_020",
  "from": "sender@domain.com",
  "to": "mcruz@cruzaccounting.ph",
  "subject": "...",
  "body": "...",
  "received_at": "2026-05-24T08:00:00+08:00" (vary dates across the past 2 weeks)
}

Return ONLY the JSON array, no markdown fences, no commentary.`;

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error('ANTHROPIC_API_KEY not set');
    process.exit(1);
  }

  const client = new Anthropic({ apiKey });
  const startMs = Date.now();

  console.log(`generating 20 seed emails via ${MODEL}...`);

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 8000,
    temperature: 1,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: USER_PROMPT }],
  });

  const latencyMs = Date.now() - startMs;
  const inputTokens = response.usage.input_tokens;
  const outputTokens = response.usage.output_tokens;
  // Sonnet 4.6: $3/1M input, $15/1M output
  const costUsd = (inputTokens * 3 + outputTokens * 15) / 1_000_000;

  console.log(`tokens: ${inputTokens} in / ${outputTokens} out | cost: $${costUsd.toFixed(4)} | latency: ${latencyMs}ms`);

  if (costUsd > COST_CAP_USD) {
    console.error(`cost $${costUsd.toFixed(4)} exceeds cap $${COST_CAP_USD}`);
    process.exit(1);
  }

  const rawText = (response.content[0] as { type: string; text: string }).text.trim();

  let emails: SeedEmail[];
  try {
    emails = JSON.parse(rawText) as SeedEmail[];
  } catch {
    console.error('failed to parse JSON from model response');
    console.error('raw:', rawText.slice(0, 500));
    process.exit(1);
  }

  if (!Array.isArray(emails) || emails.length !== 20) {
    console.error(`expected 20 emails, got ${Array.isArray(emails) ? emails.length : 'non-array'}`);
    process.exit(1);
  }

  // Spot-check: no "I hope this email finds you well" in more than 1 email
  const findingCount = emails.filter((e) =>
    e.body.toLowerCase().includes('i hope this email finds you well')
  ).length;
  if (findingCount > 1) {
    console.warn(`[warn] ${findingCount} emails contain the banned phrase — regenerate or patch`);
  }

  mkdirSync(join(process.cwd(), 'data'), { recursive: true });
  const outPath = join(process.cwd(), 'data', 'seed-inbox.jsonl');
  writeFileSync(outPath, emails.map((e) => JSON.stringify(e)).join('\n') + '\n');
  console.log(`wrote ${emails.length} emails to data/seed-inbox.jsonl`);

  // Log cost
  const costEntry = {
    ts: new Date().toISOString(),
    phase: '2',
    tool: 'generate-inbox',
    model: MODEL,
    call_tokens_in: inputTokens,
    call_tokens_out: outputTokens,
    cost_usd: costUsd,
    trace_id: null,
  };
  mkdirSync(join(process.cwd(), 'logs'), { recursive: true });
  appendFileSync(join(process.cwd(), 'logs', 'cost.jsonl'), JSON.stringify(costEntry) + '\n');
  console.log(`cost logged to logs/cost.jsonl`);
}

main();
