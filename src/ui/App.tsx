import { useEffect, useState } from "react";
import { NO_FILTER, type Filter } from "../engine/filter";
import { LEVELS, type Level } from "../engine/parse";
import type { Row } from "../engine/store";
import { readFilter, writeFilter } from "../engine/url";
import { dateAndClock, duration, number, size } from "./format";
import { Histogram } from "./Histogram";
import { LogGrid } from "./LogGrid";
import { useLogs, type Load, type Result, type Source } from "./useLogs";
import { useLongestBlock } from "./useLongestBlock";

const SMALL = 50_000;
const LARGE = 1_000_000;

function firstSource(): Source {
  const lines = new URLSearchParams(location.search).get("lines");
  return { kind: "synthetic", lines: lines === String(LARGE) ? LARGE : SMALL };
}

function regexProblem(filter: Filter): string | null {
  if (!filter.regex) return null;
  try {
    new RegExp(filter.text);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

function describe(load: Load, result: Result): string {
  if (load.state === "loading") return `Loading, ${number(load.lines)} lines so far`;
  if (load.state === "failed") return load.reason;
  if (result.failure) return result.failure;
  const searching = result.done ? "" : `, searched ${number(result.scanned)} so far`;
  return `${number(result.matched)} of ${number(load.lines)} lines match${searching}`;
}

export function App() {
  const [source, setSource] = useState(firstSource);
  const [filter, setFilter] = useState(() => readFilter(location.search));
  const [opened, setOpened] = useState<Row | null>(null);
  const problem = regexProblem(filter);

  // A half-typed pattern is often invalid. Keep the last good results until it is valid.
  const [applied, setApplied] = useState(() => (problem ? NO_FILTER : filter));
  if (!problem && applied !== filter) setApplied(filter);

  const { load, result, rowAt, show } = useLogs(source, applied);

  useEffect(() => {
    const params = new URLSearchParams(writeFilter(location.search, filter));
    if (source.kind === "synthetic" && source.lines === LARGE) params.set("lines", String(LARGE));
    else params.delete("lines");
    const query = params.toString();
    history.replaceState(null, "", query ? `?${query}` : location.pathname);
  }, [filter, source]);

  function change(part: Partial<Filter>) {
    setOpened(null);
    setFilter((previous) => ({ ...previous, ...part }));
  }

  function choose(next: Source) {
    change({ from: null, to: null }); // a time range rarely fits other logs
    setSource(next);
  }

  function toggle(level: Level) {
    const chosen = new Set(filter.levels);
    if (!chosen.delete(level)) chosen.add(level);
    change({ levels: LEVELS.filter((each) => chosen.has(each)) });
  }

  return (
    <main>
      <header>
        <div>
          <h1>logscape</h1>
          <p>
            {source.kind === "synthetic"
              ? "Made-up logs, generated in your browser. No real system is shown."
              : `${source.file.name}, read on this device. It is not uploaded.`}
          </p>
        </div>
        <div className="sources" role="group" aria-label="Choose logs">
          {[SMALL, LARGE].map((lines) => (
            <button
              key={lines}
              type="button"
              aria-pressed={source.kind === "synthetic" && source.lines === lines}
              onClick={() => choose({ kind: "synthetic", lines })}
            >
              {lines === LARGE ? "1 million lines" : `${number(lines)} lines`}
            </button>
          ))}
          <label className="file">
            Open a file
            <input
              type="file"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) choose({ kind: "file", file });
                event.target.value = ""; // so the same file can be chosen again
              }}
            />
          </label>
        </div>
      </header>

      <form className="filters" role="search" onSubmit={(event) => event.preventDefault()}>
        <label className="search">
          <span className="hidden">Search the logs</span>
          <input
            type="search"
            placeholder={filter.regex ? "Pattern, such as timeout|exhausted" : "Search text"}
            value={filter.text}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={problem !== null}
            aria-describedby="problem"
            onChange={(event) => change({ text: event.target.value })}
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={filter.regex} onChange={(event) => change({ regex: event.target.checked })} />
          Regex
        </label>
        <div className="levels" role="group" aria-label="Levels to show. None chosen means all.">
          {[...LEVELS].reverse().map((level) => (
            <button key={level} type="button" aria-pressed={filter.levels.includes(level)} onClick={() => toggle(level)}>
              {level}
            </button>
          ))}
        </div>
      </form>
      <p id="problem" className="problem" role="alert">{problem}</p>

      {result.histogram && <Histogram data={result.histogram} onZoom={(from, to) => change({ from, to })} />}

      <div className="status">
        <p role="status">{describe(load, result)}</p>
        {filter.from !== null && filter.to !== null && (
          <button type="button" onClick={() => change({ from: null, to: null })}>
            Clear time: {dateAndClock(filter.from)} to {dateAndClock(filter.to)}
          </button>
        )}
      </div>

      <LogGrid
        query={result.query}
        count={result.matched}
        busy={!result.done}
        highlight={applied.regex ? "" : applied.text}
        rowAt={rowAt}
        show={show}
        onOpen={setOpened}
        onClose={() => setOpened(null)}
      />

      {opened && (
        <section className="detail" aria-label={`Line ${number(opened.line + 1)}`}>
          <p>
            Line {number(opened.line + 1)}
            <button type="button" onClick={() => setOpened(null)}>Close</button>
          </p>
          <pre>{opened.full}</pre>
        </section>
      )}

      <Timings load={load} result={result} source={source} />
    </main>
  );
}

/** Every number here was measured while you used the page. */
function Timings({ load, result, source }: { load: Load; result: Result; source: Source }) {
  const longest = useLongestBlock(source);
  const filtering = result.failure ? "stopped" : "…";
  return (
    <dl className="timings" aria-label="Measured on this device">
      <div>
        <dt>Load</dt>
        <dd>{load.state === "ready" ? `${duration(load.ms)} for ${size(load.bytes)}, of which parsing ${duration(load.parseMs)}` : "…"}</dd>
      </div>
      <div>
        <dt>First matches</dt>
        <dd>{result.firstMs !== null ? duration(result.firstMs) : result.totalMs !== null ? "none" : filtering}</dd>
      </div>
      <div>
        <dt>Whole filter</dt>
        <dd>{result.totalMs !== null ? duration(result.totalMs) : filtering}</dd>
      </div>
      <div>
        <dt>Longest page freeze since loading began</dt>
        <dd>
          {longest === null ? "not available in this browser" : longest === 0 ? "none over 50 ms" : duration(longest)}
        </dd>
      </div>
    </dl>
  );
}
