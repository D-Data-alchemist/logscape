import { useEffect, useState } from "react";

/** Browsers only report tasks of 50ms or more. */
const supported = PerformanceObserver.supportedEntryTypes.includes("longtask");

/**
 * The longest time the page was stuck since `since` last changed, as measured by
 * the browser. 0 means nothing reached 50ms. null means this browser can't tell us.
 */
export function useLongestBlock(since: unknown): number | null {
  const [longest, setLongest] = useState(0);
  useEffect(() => {
    if (!supported) return;
    setLongest(0);
    const observer = new PerformanceObserver((list) => {
      const durations = list.getEntries().map((entry) => entry.duration);
      setLongest((previous) => Math.max(previous, ...durations));
    });
    observer.observe({ type: "longtask" });
    return () => observer.disconnect();
  }, [since]);
  return supported ? longest : null;
}
