import type { Filter } from "../engine/filter";
import type { HistogramData } from "../engine/histogram";
import type { Row } from "../engine/store";

/** Page to worker. `query` numbers let both sides ignore anything out of date. */
export type Request =
  | { type: "generate"; lines: number }
  | { type: "open"; file: File }
  | { type: "filter"; query: number; filter: Filter }
  | { type: "rows"; query: number; from: number; count: number };

/** Worker to page. */
export type Reply =
  | { type: "loading"; lines: number }
  | { type: "loaded"; lines: number; bytes: number; ms: number; parseMs: number }
  | { type: "load-failed"; reason: string }
  | Batch
  | { type: "rows"; query: number; from: number; rows: Row[] }
  | { type: "filter-failed"; query: number; reason: string };

/** Sent many times during one filter, so results show before it finishes. */
export type Batch = {
  type: "batch";
  query: number;
  scanned: number;
  matched: number;
  histogram: HistogramData | null;
  done: boolean;
  firstRows: Row[] | null; // with the first batch that has any
};

export type RegexRequest = { pattern: string } | { packed: Uint8Array };
export type RegexReply = Uint8Array; // one byte per line: 1 if it matched
