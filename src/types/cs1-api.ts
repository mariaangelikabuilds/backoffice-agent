// Vendored from cs1-labor-ph/API_CONTRACT.md v1 on 2026-05-24. Update only when cs1 publishes a v2.

export type QueryRequest = {
  /** The user's question, raw. No client-side preprocessing. */
  query: string;

  /** Optional filter on document source_type. cs2 uses this to scope
   *  retrieval (e.g., "only Republic Acts" or "only DOLE issuances").
   *  Omit for full-corpus search. */
  source_types?: Array<"labor_code" | "ra" | "pd" | "do" | "rmc">;

  /** Optional: override the default k=6 chunks-to-LLM. cs4 uses this
   *  for ablation experiments. Hard cap at 20. */
  top_k?: number;

  /** Optional: skip the semantic cache for this query. cs4 sets this
   *  during eval runs to measure cold-path latency honestly. */
  bypass_cache?: boolean;

  /** Optional: return chunks but skip the LLM synthesis step.
   *  cs4 uses this for retrieval-only evaluation. */
  retrieval_only?: boolean;
};

export type QueryResponseAnswer = {
  /** The synthesized answer with inline citations like [1], [2].
   *  Citation numbers map to the `citations` array by index+1. */
  answer: string;

  /** Set to null on the happy path. Mutually exclusive with `refusal`. */
  refusal: null;

  /** Ordered list of citations referenced in the answer, indexed from 1.
   *  Citation [1] in the answer corresponds to citations[0]. */
  citations: Citation[];

  /** Top retrieved chunks, in ranked order after RRF fusion + rerank.
   *  Length matches `top_k` (default 6). */
  chunks: ChunkResult[];

  /** Token usage from the synthesis LLM call only.
   *  Retrieval, embedding, and rerank costs accrue separately --
   *  see `cost_breakdown`. */
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };

  /** Total cost in USD for this single query, summing all upstream calls
   *  (embedding the query + rerank + synthesis LLM). Excludes infra. */
  cost_usd: number;

  cost_breakdown: {
    embedding_usd: number;
    rerank_usd: number;
    synthesis_usd: number;
  };

  /** End-to-end latency in milliseconds, measured server-side from
   *  request receipt to response serialization. */
  latency_ms: number;

  latency_breakdown: {
    embedding_ms: number;
    retrieval_ms: number;
    rerank_ms: number;
    synthesis_ms: number;
  };

  /** True if the response came from the semantic cache. cs4's eval
   *  filters on this to measure cold-path metrics honestly. */
  cache_hit: boolean;

  /** Server-generated trace ID. Echoes in the X-Trace-Id response
   *  header. Use this in bug reports. */
  trace_id: string;
};

export type QueryResponseRefusal = {
  answer: null;

  refusal: {
    /** Human-readable refusal copy. cs5's UI renders this verbatim. */
    message: string;

    /** Why the system refused. Used for analytics, not user-facing. */
    reason:
      | "out_of_corpus"      // top chunk cosine distance > 0.4
      | "rate_limited"       // per-IP rate limit hit
      | "upstream_error"     // LLM or embedding API failed after retries
      | "invalid_query";     // empty / too long / banned input

    /** When `reason = "out_of_corpus"`, the closest chunk that did
     *  retrieve, surfaced so cs5 can hint "the closest section we
     *  have is..." to the user. Null for other refusal reasons. */
    closest_chunk: ChunkResult | null;
  };

  /** Empty for refusals. The UI should not render a citation list
   *  for a refusal -- the refusal message stands alone. */
  citations: [];

  /** Empty for "out_of_corpus" (no chunks crossed the threshold).
   *  Other refusal reasons may include retrieval results for debug. */
  chunks: ChunkResult[];

  usage: {
    prompt_tokens: 0;
    completion_tokens: 0;
    total_tokens: 0;
  };

  cost_usd: number;        // Just the embedding cost; synthesis was skipped.
  cost_breakdown: { embedding_usd: number; rerank_usd: 0; synthesis_usd: 0 };

  latency_ms: number;
  latency_breakdown: {
    embedding_ms: number;
    retrieval_ms: number;
    rerank_ms: 0;
    synthesis_ms: 0;
  };

  cache_hit: false;        // Refusals are never cached.
  trace_id: string;
};

export type QueryResponse = QueryResponseAnswer | QueryResponseRefusal;

// Discriminated union. Narrow with loose-equality null check so that
// missing-property (undefined) values from non-contract callers also
// classify as answers, not refusals. R-003 in cs3 CASE_STUDY.md.
export function isRefusal(r: QueryResponse): r is QueryResponseRefusal {
  return r.refusal != null;
}

/** A single citation referenced inline in the answer.
 *  citations[i] maps to the inline marker [i+1] in `answer`. */
export type Citation = {
  /** Display label, exactly as it appears in the corpus.
   *  Examples: "Article 297", "Section 6", "RA 11210 § 6".
   *  Sourced from chunks.metadata.citation_label per D-009. */
  label: string;

  /** Stable internal chunk ID. Used by cs5 to wire the citation hover
   *  state to the chunk preview. */
  chunk_id: number;

  /** Source URL of the original document (officialgazette.gov.ph/...).
   *  cs5's "see source" link target. */
  source_url: string;

  /** The exact passage from the corpus that grounds this citation.
   *  cs5 renders this in the hover state. Length capped server-side
   *  at ~400 chars; full chunk content is in `chunks[].content`. */
  excerpt: string;

  /** Source classification (D-009 + D-011). cs5's citation hover
   *  may color-code by source_type. */
  source_type: "labor_code" | "ra" | "pd" | "do" | "rmc";
};

/** A retrieved chunk with its score and metadata.
 *  Returned in `chunks` (full retrieval result) and as
 *  `closest_chunk` on refusal. */
export type ChunkResult = {
  /** Primary key in the chunks table. */
  id: number;

  /** Foreign key to documents.id. cs2 uses this to scope follow-up
   *  queries to "more from this document". */
  document_id: number;

  /** Order within document. cs5 may show "Article 296 -> Article 297
   *  -> Article 298" navigation using ord +/- 1. */
  ord: number;

  /** Full chunk content. May be long (up to 600 tokens of text). */
  content: string;

  /** Cosine distance from the query embedding (0 = identical, 2 = opposite).
   *  Used by the refusal gate: > 0.4 triggers refusal (D-003). */
  distance: number;

  /** RRF score after fusion of vector + BM25 legs. Higher = better.
   *  Useful for cs4 to ablate retrieval quality. */
  rrf_score: number;

  /** Reranker score from Cohere rerank-3 (or null if reranker bypassed
   *  via debug flag). */
  rerank_score: number | null;

  /** Embedded metadata: section_path, citation_label, source_type pulled
   *  from chunks.metadata + documents.source_type at retrieval time. */
  metadata: {
    citation_label: string | null;
    section_path: string | null;
    source_type: "labor_code" | "ra" | "pd" | "do" | "rmc";
    source_url: string;
    document_title: string;
  };
};
