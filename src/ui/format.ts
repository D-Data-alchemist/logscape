export const number = (value: number) => value.toLocaleString("en-GB");

export function duration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}

export const size = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

/** Times are always shown in UTC, which is how logs are usually written. */
export function clock(time: number, withMilliseconds = false): string {
  return Number.isNaN(time) ? "" : new Date(time).toISOString().slice(11, withMilliseconds ? 23 : 19);
}

export function dateAndClock(time: number): string {
  return Number.isNaN(time) ? "no time" : `${new Date(time).toISOString().slice(0, 10)} ${clock(time)}`;
}
