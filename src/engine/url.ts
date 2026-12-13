import { NO_FILTER, type Filter } from "./filter";
import { LEVELS, type Level } from "./parse";

/** Filters live in the URL, so a view can be reloaded, bookmarked or shared. */
export function readFilter(search: string): Filter {
  const params = new URLSearchParams(search);
  const levels = (params.get("levels") ?? "").split(",");
  return {
    ...NO_FILTER,
    text: params.get("q") ?? "",
    regex: params.get("regex") === "1",
    levels: LEVELS.filter((level: Level) => levels.includes(level)),
    from: readTime(params.get("from")),
    to: readTime(params.get("to")),
  };
}

/** Changes only the filter's own parameters. */
export function writeFilter(search: string, filter: Filter): string {
  const params = new URLSearchParams(search);
  const set = (name: string, value: string) => (value ? params.set(name, value) : params.delete(name));
  set("q", filter.text);
  set("regex", filter.regex ? "1" : "");
  set("levels", filter.levels.join(","));
  set("from", filter.from === null ? "" : new Date(filter.from).toISOString());
  set("to", filter.to === null ? "" : new Date(filter.to).toISOString());
  return params.toString();
}

function readTime(value: string | null): number | null {
  const time = Date.parse(value ?? "");
  return Number.isNaN(time) ? null : time;
}
