import { useState, type KeyboardEvent } from "react";
import { BUCKETS, type HistogramData } from "../engine/histogram";
import { clock, dateAndClock, number } from "./format";

type Props = { data: HistogramData; onZoom: (from: number, to: number) => void };

/** Matching lines over time. Choosing a bar narrows the view to that time. */
export function Histogram({ data, onZoom }: Props) {
  const [active, setActive] = useState(0); // the one bar that Tab reaches
  const [pointed, setPointed] = useState<number | null>(null);
  const tallest = Math.max(1, ...data.all);
  const width = (data.to - data.from) / BUCKETS;
  const start = (bar: number) => data.from + bar * width;
  const label = (bar: number) =>
    `${dateAndClock(start(bar))} to ${clock(start(bar + 1))}: ${number(data.all[bar])} lines, ${number(data.errors[bar])} errors`;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = Math.min(Math.max(active + step, 0), BUCKETS - 1);
    setActive(next);
    (event.currentTarget.children[next] as HTMLElement).focus();
  }

  return (
    <section className="histogram" aria-label="Lines over time">
      <div
        className="bars"
        role="group"
        aria-label="Choose a bar to zoom in. Use the arrow keys to move."
        onKeyDown={onKeyDown}
      >
        {data.all.map((count, bar) => (
          <button
            key={bar}
            type="button"
            tabIndex={bar === active ? 0 : -1}
            aria-label={label(bar)}
            disabled={width < 1}
            onClick={() => onZoom(Math.floor(start(bar)), Math.ceil(start(bar + 1)))}
            onFocus={() => {
              setActive(bar);
              setPointed(bar);
            }}
            onBlur={() => setPointed(null)}
            onPointerEnter={() => setPointed(bar)}
            onPointerLeave={() => setPointed(null)}
          >
            <span className="all" style={{ height: `${(count / tallest) * 100}%` }}>
              <span className="errors" style={{ height: `${count ? (data.errors[bar] / count) * 100 : 0}%` }} />
            </span>
          </button>
        ))}
      </div>
      <p className="axis">
        <span>{clock(data.from)}</span>
        <span>{pointed === null ? <Legend /> : label(pointed)}</span>
        <span>{clock(data.to)}</span>
      </p>
    </section>
  );
}

function Legend() {
  return (
    <>
      <i className="key" /> all lines <i className="key error" /> errors
    </>
  );
}
