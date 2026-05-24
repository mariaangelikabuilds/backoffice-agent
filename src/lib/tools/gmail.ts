// TODO swap for real Gmail API in cs2 v0.2 — requires OAuth consent screen setup // ai-ok
// No googleapis import. Pure stub that logs to data/sent-stub.jsonl.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface GmailDraft {
  to: string;
  subject: string;
  body: string;
  citations: Array<{ label: string; source_url: string }>;
}

export interface GmailSendResult {
  message_id: string;
  stub: true;
}

const STUB_LOG = join(process.cwd(), 'data', 'sent-stub.jsonl');

export async function sendGmail(draft: GmailDraft): Promise<GmailSendResult> {
  mkdirSync(join(process.cwd(), 'data'), { recursive: true });
  const fakeMessageId = `stub_msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const record = {
    ts: new Date().toISOString(),
    message_id: fakeMessageId,
    to: draft.to,
    subject: draft.subject,
    body_length: draft.body.length,
    citation_count: draft.citations.length,
    stub: true,
  };
  appendFileSync(STUB_LOG, JSON.stringify(record) + '\n');
  return { message_id: fakeMessageId, stub: true };
}
