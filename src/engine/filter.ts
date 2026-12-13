import { LEVELS, type Level } from "./parse";
import type { LogStore } from "./store";

export type Filter = {
  text: string;
  regex: boolean; // is `text` a regular expression?
  levels: Level[]; // empty means every level
  from: number | null; // milliseconds, included
  to: number | null; // milliseconds, not included
};

export const NO_FILTER: Filter = { text: "", regex: false, levels: [], from: null, to: null };

/**
 * Lines in [start, end) that pass the level, time and plain text filters.
 * A regular expression is not run here. See worker/regexRunner.ts.
 */
export function filterLines(store: LogStore, filter: Filter, start: number, end: number): Uint32Array {
  const wanted = LEVELS.map((level) => filter.levels.length === 0 || filter.levels.includes(level));
  const anyTime = filter.from === null && filter.to === null;
  const from = filter.from ?? -Infinity;
  const to = filter.to ?? Infinity;
  const needle = filter.regex || filter.text === "" ? null : toNeedle(filter.text);

  const found = new Uint32Array(end - start);
  let count = 0;
  for (let line = start; line < end; line++) {
    if (!wanted[store.levels[line]]) continue;
    // A line with no time gives NaN, which fails both comparisons.
    if (!anyTime && !(store.times[line] >= from && store.times[line] < to)) continue;
    if (needle && !contains(store.bytes, store.starts[line], store.end(line), needle)) continue;
    found[count++] = line;
  }
  return found.subarray(0, count);
}

/** The search text as UTF-8, with A to Z made lowercase. */
export function toNeedle(text: string): Uint8Array {
  return new TextEncoder().encode(text).map(lower);
}

/** Looks for the needle in the raw bytes. Ignores case for A to Z only. */
export function contains(bytes: Uint8Array, start: number, end: number, needle: Uint8Array): boolean {
  const first = needle[0];
  const last = end - needle.length;
  for (let at = start; at <= last; at++) {
    if (lower(bytes[at]) !== first) continue;
    let i = 1;
    while (i < needle.length && lower(bytes[at + i]) === needle[i]) i++;
    if (i === needle.length) return true;
  }
  return false;
}

function lower(byte: number): number {
  return byte >= 65 && byte <= 90 ? byte + 32 : byte;
}
