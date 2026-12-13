import { describe, expect, it } from "vitest";
import { MAX_HEIGHT, ScrollMap } from "../src/engine/scroll";

const ROW = 28;
const VIEW = 560;

function mapOf(rows: number): ScrollMap {
  const map = new ScrollMap();
  map.resize(rows, ROW, VIEW);
  return map;
}

describe("a short list", () => {
  it("uses the browser's scrolling unchanged", () => {
    const map = mapOf(1000);
    expect(map.height).toBe(28_000);
    map.scrolled(123);
    expect(map.position).toBe(123);
    map.scrolled(9000);
    expect(map.position).toBe(9000);
  });

  it("stays at the top when everything fits", () => {
    const map = mapOf(3);
    map.scrolled(50);
    expect(map.position).toBe(0);
  });
});

describe("a million rows", () => {
  const last = 1_000_000 * ROW - VIEW;

  it("never asks for an element taller than the limit", () => {
    expect(mapOf(1_000_000).height).toBe(MAX_HEIGHT);
  });

  it("moves pixel by pixel for small movements, so no row is skipped", () => {
    const map = mapOf(1_000_000);
    map.scrolled(100);
    map.scrolled(160);
    expect(map.position).toBe(160);
  });

  it("jumps in proportion when the scrollbar is dragged", () => {
    const map = mapOf(1_000_000);
    map.scrolled((MAX_HEIGHT - VIEW) / 2);
    expect(map.position).toBeCloseTo(last / 2);
    map.scrolled(MAX_HEIGHT - VIEW);
    expect(map.position).toBe(last);
  });

  it("puts the scrollbar back in step without moving the rows", () => {
    const map = mapOf(1_000_000);
    map.moveTo(5_000_000);
    const before = map.settledTop();
    map.scrolled(before + 400);
    const settled = map.settledTop();
    expect(settled).toBeLessThan(before + 400);
    map.scrolled(Math.round(settled)); // the browser reports our own change, rounded
    expect(map.position).toBe(5_000_400);
  });

  it("reaches the very last row from the keyboard", () => {
    const map = mapOf(1_000_000);
    expect(map.moveTo(Infinity)).toBe(MAX_HEIGHT - VIEW);
    expect(map.position).toBe(last);
  });

  it("stays inside the list when a filter shortens it", () => {
    const map = mapOf(1_000_000);
    map.moveTo(Infinity);
    map.resize(100, ROW, VIEW);
    expect(map.position).toBe(100 * ROW - VIEW);
  });
});
