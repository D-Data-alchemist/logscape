/**
 * Read the time and level from the start of a log line, working on raw bytes.
 * Making a string for each of a million lines would be far slower.
 */

export const LEVELS = ["other", "debug", "info", "warn", "error"] as const;
export type Level = (typeof LEVELS)[number];

export type ParsedLine = {
  time: number; // milliseconds since 1970 in UTC, or NaN
  level: number; // place in LEVELS
  messageStart: number; // where the text after the time and level begins
};

const LEVEL_WORDS: Record<string, Level> = {
  trace: "debug", debug: "debug",
  info: "info", notice: "info",
  warn: "warn", warning: "warn",
  err: "error", error: "error", fatal: "error", critical: "error",
};
const LEVEL_BYTES = Object.entries(LEVEL_WORDS).map(([word, level]) => ({
  letters: [...word].map((letter) => letter.charCodeAt(0)),
  level: LEVELS.indexOf(level),
}));
/** A level further along than this is more likely to be part of the message. */
const LEVEL_SEARCH = 48;
const DAY = 86_400_000;

export class LineParser {
  // Lines next to each other are nearly always from the same day, so the date is
  // only worked out when it changes.
  private date = -1;
  private dayStart = 0;

  parse(bytes: Uint8Array, start: number, end: number): ParsedLine {
    let at = bytes[start] === 0x5b ? start + 1 : start; // skip a leading [
    let time = NaN;
    const timeEnd = this.timestamp(bytes, at, end);
    if (timeEnd > 0) {
      time = this.time;
      at = timeEnd;
    } else {
      at = start;
    }

    const limit = Math.min(end, at + LEVEL_SEARCH);
    for (let i = at; i < limit; i++) {
      if (!isLetter(bytes[i]) || (i > start && isLetter(bytes[i - 1]))) continue;
      for (const { letters, level } of LEVEL_BYTES) {
        if (startsWith(bytes, i, end, letters)) {
          // Only cut the level off the message when nothing comes before it.
          const first = skipPunctuation(bytes, at, end) === i;
          const after = skipPunctuation(bytes, first ? i + letters.length : at, end);
          return { time, level, messageStart: after };
        }
      }
    }
    return { time, level: 0, messageStart: timeEnd > 0 ? skipPunctuation(bytes, at, end) : start };
  }

  private time = NaN;

  /** Reads 2026-01-31T12:30:00.123Z and close relatives. Returns where it ends, or 0. */
  private timestamp(bytes: Uint8Array, at: number, end: number): number {
    if (end - at < 19) return 0;
    const separator = bytes[at + 10];
    if (bytes[at + 4] !== 0x2d || bytes[at + 7] !== 0x2d) return 0; // -
    if (separator !== 0x54 && separator !== 0x20) return 0; // T or space
    if (bytes[at + 13] !== 0x3a || bytes[at + 16] !== 0x3a) return 0; // :

    const year = digits(bytes, at, 4);
    const month = digits(bytes, at + 5, 2);
    const day = digits(bytes, at + 8, 2);
    const hour = digits(bytes, at + 11, 2);
    const minute = digits(bytes, at + 14, 2);
    const second = digits(bytes, at + 17, 2);
    if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return 0;
    if (!(year >= 1970 && hour < 24 && minute < 60 && second <= 60)) return 0;

    const date = year * 10_000 + month * 100 + day;
    if (date !== this.date) {
      this.date = date;
      this.dayStart = Date.UTC(year, month - 1, day);
    }
    let time = this.dayStart + ((hour * 60 + minute) * 60 + second) * 1000;

    let next = at + 19;
    if (next < end && (bytes[next] === 0x2e || bytes[next] === 0x2c)) { // . or ,
      next++;
      for (let scale = 100; next < end && isDigit(bytes[next]); next++, scale /= 10) {
        if (scale >= 1) time += (bytes[next] - 48) * scale;
      }
    }
    if (bytes[next] === 0x5a) {
      next++; // Z
    } else if (end - next >= 6 && (bytes[next] === 0x2b || bytes[next] === 0x2d) && bytes[next + 3] === 0x3a) {
      const offset = digits(bytes, next + 1, 2) * 60 + digits(bytes, next + 4, 2);
      if (!Number.isNaN(offset) && offset * 60_000 < DAY) {
        time += (bytes[next] === 0x2d ? offset : -offset) * 60_000;
        next += 6;
      }
    }
    this.time = time;
    return next;
  }
}

function digits(bytes: Uint8Array, at: number, count: number): number {
  let value = 0;
  for (let i = at; i < at + count; i++) {
    if (!isDigit(bytes[i])) return NaN;
    value = value * 10 + bytes[i] - 48;
  }
  return value;
}

const isDigit = (byte: number) => byte >= 48 && byte <= 57;

function isLetter(byte: number): boolean {
  const lower = byte | 0x20;
  return lower >= 97 && lower <= 122;
}

/** Ignores case, and needs the word to end there. */
function startsWith(bytes: Uint8Array, at: number, end: number, letters: number[]): boolean {
  if (at + letters.length > end) return false;
  for (let i = 0; i < letters.length; i++) {
    if ((bytes[at + i] | 0x20) !== letters[i]) return false;
  }
  return at + letters.length === end || !isLetter(bytes[at + letters.length]);
}

/** Skips spaces and the marks that often surround a level: [ ] : | */
function skipPunctuation(bytes: Uint8Array, at: number, end: number): number {
  for (; at < end; at++) {
    const byte = bytes[at];
    if (byte !== 0x20 && byte !== 0x09 && byte !== 0x5b && byte !== 0x5d && byte !== 0x3a && byte !== 0x7c) break;
  }
  return at;
}
