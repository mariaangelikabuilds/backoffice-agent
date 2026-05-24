import type { QueryResponse } from "@/types/cs1-api";
import { isRefusal } from "@/types/cs1-api";

// Demonstrates that isRefusal narrows QueryResponse correctly.
// If the discriminated union is misconfigured, tsc --noEmit catches it here.
export function extractResponseText(response: QueryResponse): string {
  if (isRefusal(response)) {
    // Within this branch, tsc knows response.refusal is non-null
    return response.refusal.message;
  }
  // Within this branch, tsc knows response.answer is string (not null)
  return response.answer;
}
