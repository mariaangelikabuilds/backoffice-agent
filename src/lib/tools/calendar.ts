// TODO swap for real Google Calendar API in cs2 v0.2 — requires OAuth consent screen setup // ai-ok
// No googleapis import. Pure stub that logs to data/calendar-stub.jsonl.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface CalendarSlotArgs {
  summary: string;
  attendees: string[];
  preferred_date?: string;
}

export interface CalendarSlotResult {
  event_id: string;
  slot: string;
  stub: true;
}

const STUB_LOG = join(process.cwd(), 'data', 'calendar-stub.jsonl');

const FIXTURE_SLOTS = [
  'Monday 2026-06-02 at 10:00 AM PHT',
  'Tuesday 2026-06-03 at 2:00 PM PHT',
  'Wednesday 2026-06-04 at 9:00 AM PHT',
  'Thursday 2026-06-05 at 3:00 PM PHT',
  'Friday 2026-06-06 at 11:00 AM PHT',
];

export async function proposeCalendarSlot(args: CalendarSlotArgs): Promise<CalendarSlotResult> {
  mkdirSync(join(process.cwd(), 'data'), { recursive: true });
  const slotIndex = Math.abs(hashString(args.summary)) % FIXTURE_SLOTS.length;
  const slot = FIXTURE_SLOTS[slotIndex];
  const fakeEventId = `stub_evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const record = {
    ts: new Date().toISOString(),
    event_id: fakeEventId,
    summary: args.summary,
    attendees: args.attendees,
    slot,
    stub: true,
  };
  appendFileSync(STUB_LOG, JSON.stringify(record) + '\n');
  return { event_id: fakeEventId, slot, stub: true };
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return h;
}
