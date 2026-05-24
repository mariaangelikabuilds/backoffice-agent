import type { QueryResponse } from "./cs1-api";

export type TaskState =
  | "draft"
  | "awaiting_approval"
  | "approved"
  | "rejected"
  | "sent"
  | "failed";

type RagToolCall = {
  tool_name: "rag";
  input: {
    query: string;
    source_types?: Array<"labor_code" | "ra" | "pd" | "do" | "rmc">;
  };
  output?: QueryResponse;
  called_at: string;
};

type GmailToolCall = {
  tool_name: "gmail";
  input: {
    draft_id: string;
    to: string;
    subject: string;
    body: string;
  };
  output?: {
    message_id: string;
  };
  called_at: string;
};

type CalendarToolCall = {
  tool_name: "calendar";
  input: {
    summary: string;
    attendees: string[];
    proposed_at: string;
  };
  output?: {
    event_id: string;
    slot: string;
  };
  called_at: string;
};

export type ToolCall = RagToolCall | GmailToolCall | CalendarToolCall;

export type ApprovalGate = {
  decided_by: string;
  decided_at: string;
  decision: "approved" | "rejected";
  rationale: string | null;
};
