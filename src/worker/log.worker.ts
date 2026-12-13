/**
 * Holds the logs and does all the heavy work, so the page never has to.
 *
 * Long jobs run in slices. Between slices the worker reads its messages, which is
 * how a new filter can cancel an old one, and how rows can be sent while filtering.
 */
import { filterLines, type Filter } from "../engine/filter";
import { generate } from "../engine/generate";
import { Histogram } from "../engine/histogram";
import { LogStore, type Row } from "../engine/store";
import type { Reply, Request } from "./protocol";
import { Cancelled, RegexRunner, TooSlow } from "./regexRunner";

const SLICE = 20_000; // lines
const REGEX_LIMIT = 2000; // milliseconds for one slice
const FIRST_ROWS = 100;
const MAX_FILE = 1024 ** 3;

let store = new LogStore();
let loadNumber = 0;
let queryNumber = 0;
let matches = new Uint32Array();
let matched = 0;
let runner: RegexRunner | null = null;

const reply = (message: Reply) => postMessage(message);

onmessage = ({ data }: MessageEvent<Request>) => {
  switch (data.type) {
    case "generate":
      return void load(data.lines * 90, generatedChunks(data.lines));
    case "open":
      if (data.file.size > MAX_FILE) {
        return reply({ type: "load-failed", reason: "That file is over 1 GB, which is the most this tool opens." });
      }
      return void load(data.file.size + 1, fileChunks(data.file));
    case "filter":
      return void runFilter(data.query, data.filter);
    case "rows":
      if (data.query === queryNumber) {
        reply({ type: "rows", query: data.query, from: data.from, rows: rows(data.from, data.count) });
      }
  }
};

async function* generatedChunks(lines: number): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  let yielded = performance.now();
  for (const text of generate(lines)) {
    yield encoder.encode(text);
    if (performance.now() - yielded > 50) {
      await nextTurn(); // so a newer request can be read
      yielded = performance.now();
    }
  }
}

async function* fileChunks(file: File): AsyncGenerator<Uint8Array> {
  const reader = file.stream().getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    void reader.cancel(); // stop reading if another load took over
  }
}

async function load(expectedBytes: number, chunks: AsyncGenerator<Uint8Array>): Promise<void> {
  const number = ++loadNumber;
  queryNumber = 0;
  runner?.stop();
  const started = performance.now();
  let reported = started;
  let parseMs = 0; // the rest is making or reading the text
  try {
    store = new LogStore(0); // let go of the old logs before making room for new ones
    matches = new Uint32Array();
    matched = 0;
    const next = new LogStore(expectedBytes);
    for await (const chunk of chunks) {
      if (number !== loadNumber) return;
      const parsing = performance.now();
      next.append(chunk);
      parseMs += performance.now() - parsing;
      if (performance.now() - reported > 100) {
        reported = performance.now();
        reply({ type: "loading", lines: next.lines });
      }
    }
    next.finish();
    store = next;
    reply({ type: "loaded", lines: store.lines, bytes: store.size, ms: performance.now() - started, parseMs });
  } catch (error) {
    if (number === loadNumber) reply({ type: "load-failed", reason: `Couldn't load that: ${String(error)}` });
  }
}

async function runFilter(query: number, filter: Filter): Promise<void> {
  queryNumber = query;
  runner?.stop();
  runner = null;
  const current = store;
  const found = new Uint32Array(current.lines);
  matches = found;
  matched = 0;

  const from = filter.from ?? current.firstTime;
  const to = filter.to ?? current.lastTime + 1;
  const histogram = to > from && Number.isFinite(to - from) ? new Histogram(from, to) : null;
  let sentRows = false;

  try {
    const regex = filter.regex && filter.text !== "" ? startRegex(filter.text) : null;
    let scanned = 0;
    do {
      const end = Math.min(scanned + SLICE, current.lines);
      let lines = filterLines(current, filter, scanned, end);
      if (regex && lines.length > 0) {
        const flags = await regex.test(current.pack(lines));
        lines = lines.filter((_, i) => flags[i] === 1);
      }
      if (query !== queryNumber) return;

      found.set(lines, matched);
      matched += lines.length;
      histogram?.add(current, lines);
      scanned = end;
      const firstRows: Row[] | null = !sentRows && matched > 0 ? rows(0, FIRST_ROWS) : null;
      sentRows ||= firstRows !== null;
      reply({
        type: "batch", query, scanned, matched, firstRows,
        histogram: histogram?.data() ?? null,
        done: scanned === current.lines,
      });
      await nextTurn();
      if (query !== queryNumber) return;
    } while (scanned < current.lines);
    regex?.stop();
  } catch (error) {
    if (error instanceof Cancelled || query !== queryNumber) return;
    const reason =
      error instanceof TooSlow
        ? "That pattern was too slow, so I stopped it. Try a simpler one."
        : `That pattern failed: ${String(error)}`;
    reply({ type: "filter-failed", query, reason });
  }
}

function startRegex(pattern: string): RegexRunner {
  const worker = new Worker(new URL("./regex.worker.ts", import.meta.url), { type: "module" });
  runner = new RegexRunner(pattern, worker, REGEX_LIMIT);
  return runner;
}

function rows(from: number, count: number) {
  return Array.from(matches.subarray(from, Math.min(from + count, matched)), (line) => store.row(line));
}

/** Let waiting messages be handled. setTimeout would add about 4ms every time. */
const channel = new MessageChannel();
const waiting: (() => void)[] = [];
channel.port1.onmessage = () => waiting.shift()?.();

function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    waiting.push(resolve);
    channel.port2.postMessage(null);
  });
}
