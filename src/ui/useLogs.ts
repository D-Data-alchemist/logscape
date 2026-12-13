import { useCallback, useEffect, useRef, useState } from "react";
import type { Filter } from "../engine/filter";
import type { HistogramData } from "../engine/histogram";
import type { Row } from "../engine/store";
import type { Reply, Request } from "../worker/protocol";

export type Source = { kind: "synthetic"; lines: number } | { kind: "file"; file: File };

export type Load =
  | { state: "loading"; lines: number }
  | { state: "ready"; lines: number; bytes: number; ms: number; parseMs: number }
  | { state: "failed"; reason: string };

export type Result = {
  query: number;
  matched: number;
  scanned: number;
  done: boolean;
  histogram: HistogramData | null;
  firstMs: number | null; // until the first matches reached the page
  totalMs: number | null; // until the last batch reached the page
  failure: string | null;
};

type Window = { query: number; from: number; rows: Row[] };

const EXTRA = 50; // rows fetched above and below what is visible
const NO_RESULT: Result = {
  query: 0, matched: 0, scanned: 0, done: false, histogram: null, firstMs: null, totalMs: null, failure: null,
};

/** Talks to the worker. The page only ever holds the rows near the screen. */
export function useLogs(source: Source, filter: Filter) {
  const [load, setLoad] = useState<Load>({ state: "loading", lines: 0 });
  const [result, setResult] = useState<Result>(NO_RESULT);
  const [rows, setRows] = useState<Window>({ query: 0, from: 0, rows: [] });

  const worker = useRef<Worker | null>(null);
  const query = useRef(0);
  const asked = useRef(0); // when the current filter was asked for
  const waitingFor = useRef<number | null>(null); // the query whose rows are on their way

  const send = useCallback((request: Request) => worker.current?.postMessage(request), []);

  useEffect(() => {
    const current = new Worker(new URL("../worker/log.worker.ts", import.meta.url), { type: "module" });
    worker.current = current;

    current.onmessage = ({ data }: MessageEvent<Reply>) => {
      switch (data.type) {
        case "loading":
          return setLoad({ state: "loading", lines: data.lines });
        case "loaded":
          return setLoad({ state: "ready", lines: data.lines, bytes: data.bytes, ms: data.ms, parseMs: data.parseMs });
        case "load-failed":
          return setLoad({ state: "failed", reason: data.reason });
        case "rows":
          if (data.query !== query.current) return;
          waitingFor.current = null;
          return setRows({ query: data.query, from: data.from, rows: data.rows });
        case "filter-failed":
          if (data.query !== query.current) return;
          return setResult({ ...NO_RESULT, query: data.query, done: true, failure: data.reason });
        case "batch": {
          if (data.query !== query.current) return;
          const ms = performance.now() - asked.current;
          if (data.firstRows) setRows({ query: data.query, from: 0, rows: data.firstRows });
          setResult((previous) => ({
            query: data.query,
            matched: data.matched,
            scanned: data.scanned,
            done: data.done,
            histogram: data.histogram,
            firstMs: data.firstRows ? ms : previous.query === data.query ? previous.firstMs : null,
            totalMs: data.done ? ms : null,
            failure: null,
          }));
        }
      }
    };
    current.onerror = (event) => setLoad({ state: "failed", reason: `The worker stopped: ${event.message}` });
    return () => current.terminate();
  }, []);

  useEffect(() => {
    query.current++; // anything still arriving for the old logs is now out of date
    setLoad({ state: "loading", lines: 0 });
    setResult({ ...NO_RESULT, query: query.current });
    if (source.kind === "file") send({ type: "open", file: source.file });
    else send({ type: "generate", lines: source.lines });
  }, [source, send]);

  const ready = load.state === "ready";
  useEffect(() => {
    if (!ready) return;
    query.current++;
    waitingFor.current = null;
    asked.current = performance.now();
    // Keep the old rows on screen until new ones arrive, but don't call them finished.
    setResult((previous) => ({ ...previous, scanned: 0, done: false, firstMs: null, totalMs: null, failure: null }));
    send({ type: "filter", query: query.current, filter });
  }, [ready, filter, send]);

  /** Fetch rows unless they are here already. Only one request is out at a time. */
  const show = useCallback(
    (first: number, last: number) => {
      const { query: current, matched } = result;
      const end = Math.min(last, matched);
      const here = rows.query === current && first >= rows.from && end <= rows.from + rows.rows.length;
      if (here || first >= end || waitingFor.current === current) return;
      waitingFor.current = current;
      const from = Math.max(0, first - EXTRA);
      send({ type: "rows", query: current, from, count: last - from + EXTRA });
    },
    [result, rows, send],
  );

  const rowAt = (place: number): Row | undefined =>
    rows.query === result.query ? rows.rows[place - rows.from] : undefined;

  return { load, result, rowAt, show };
}
