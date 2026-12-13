import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ScrollMap } from "../engine/scroll";
import type { Row } from "../engine/store";
import { clock, number } from "./format";

const ROW_HEIGHT = 28; // also in style.css
const SETTLE_AFTER = 150; // ms without scrolling

type Props = {
  query: number;
  count: number;
  busy: boolean;
  highlight: string;
  rowAt: (place: number) => Row | undefined;
  show: (first: number, last: number) => void;
  onOpen: (row: Row) => void;
  onClose: () => void;
};

/**
 * A grid that only ever draws the rows on screen.
 *
 * The rows sit in a box that sticks to the top of the scrolling area, so the
 * browser's own scrolling never moves them. They are placed from `position`.
 */
export function LogGrid({ query, count, busy, highlight, rowAt, show, onOpen, onClose }: Props) {
  const grid = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const map = useRef(new ScrollMap());
  const settle = useRef(0);
  const [viewport, setViewport] = useState(0);
  const [position, setPosition] = useState(0);
  const [height, setHeight] = useState(0);
  const [active, setActive] = useState(0);

  const moveTo = useCallback((target: number) => {
    scroller.current!.scrollTop = map.current.moveTo(target);
    setPosition(map.current.position);
  }, []);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setViewport(entry.contentRect.height));
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    map.current.resize(count, ROW_HEIGHT, viewport);
    setHeight(map.current.height);
    setPosition(map.current.position);
  }, [count, viewport]);

  useLayoutEffect(() => {
    setActive(0);
    moveTo(0);
  }, [query, moveTo]);

  const first = Math.floor(position / ROW_HEIGHT);
  const last = Math.min(count, Math.ceil((position + viewport) / ROW_HEIGHT));
  useEffect(() => show(first, last), [show, first, last]);

  function onScroll() {
    map.current.scrolled(scroller.current!.scrollTop);
    setPosition(map.current.position);
    clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      if (scroller.current) scroller.current.scrollTop = map.current.settledTop();
    }, SETTLE_AFTER);
  }

  function select(place: number) {
    const next = Math.min(Math.max(place, 0), count - 1);
    setActive(next);
    const top = next * ROW_HEIGHT;
    if (top < position) moveTo(top);
    else if (top + ROW_HEIGHT > position + viewport) moveTo(top + ROW_HEIGHT - viewport);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || count === 0) return;
    const page = Math.max(1, Math.floor(viewport / ROW_HEIGHT) - 1);
    const row = rowAt(active);
    const actions: Record<string, () => void> = {
      ArrowDown: () => select(active + 1),
      ArrowUp: () => select(active - 1),
      PageDown: () => select(active + page),
      PageUp: () => select(active - page),
      Home: () => select(0),
      End: () => select(count - 1),
      Enter: () => row && onOpen(row),
      Escape: onClose,
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  const places = Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i);
  const activeShown = active >= first && active < last;

  return (
    <div
      ref={grid}
      className="grid"
      role="grid"
      tabIndex={0}
      aria-label="Log lines"
      aria-rowcount={count + 1}
      aria-colcount={4}
      aria-busy={busy}
      aria-activedescendant={activeShown ? `row-${active}` : undefined}
      onKeyDown={onKeyDown}
    >
      <div role="rowgroup">
        <div className="row head" role="row" aria-rowindex={1}>
          <span role="columnheader" aria-colindex={1} className="line">Line</span>
          <span role="columnheader" aria-colindex={2}>Time (UTC)</span>
          <span role="columnheader" aria-colindex={3}>Level</span>
          <span role="columnheader" aria-colindex={4}>Message</span>
        </div>
      </div>
      <div ref={scroller} className="scroller" role="rowgroup" tabIndex={-1} onScroll={onScroll}>
        <div role="presentation" style={{ height: Math.max(height, viewport) }}>
          <div className="window" role="presentation" style={{ height: viewport }}>
            {places.map((place) => {
              const row = rowAt(place);
              return (
                <div
                  key={place}
                  id={`row-${place}`}
                  role="row"
                  aria-rowindex={place + 2}
                  aria-selected={place === active}
                  className={`row ${row?.level ?? ""}`}
                  style={{ transform: `translateY(${place * ROW_HEIGHT - position}px)` }}
                  onClick={() => {
                    setActive(place);
                    grid.current!.focus();
                    if (row) onOpen(row);
                  }}
                >
                  <span role="gridcell" aria-colindex={1} className="line">{row && number(row.line + 1)}</span>
                  <span role="gridcell" aria-colindex={2}>{row && clock(row.time, true)}</span>
                  <span role="gridcell" aria-colindex={3}>{row && row.level !== "other" && row.level}</span>
                  <span role="gridcell" aria-colindex={4} className="message">
                    {row && <Marked text={row.message} find={highlight} />}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Marks plain text matches. Regular expressions aren't marked, because running
 * one here could freeze the page, which is what the workers are for.
 */
function Marked({ text, find }: { text: string; find: string }) {
  if (!find) return text;
  const parts = [];
  const haystack = text.toLowerCase();
  const needle = find.toLowerCase();
  let from = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, from)) {
    parts.push(text.slice(from, at), <mark key={at}>{text.slice(at, at + needle.length)}</mark>);
    from = at + needle.length;
  }
  return [...parts, text.slice(from)];
}
