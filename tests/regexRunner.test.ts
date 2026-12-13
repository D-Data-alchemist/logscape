import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Cancelled, RegexRunner, TooSlow, type WorkerLike } from "../src/worker/regexRunner";

/** A worker that only answers when told to. */
function fakeWorker() {
  const worker: WorkerLike = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null };
  const answer = (data: Uint8Array) => worker.onmessage!({ data } as MessageEvent);
  return { worker, answer };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("returns the worker's answer and keeps the worker for the next batch", async () => {
  const { worker, answer } = fakeWorker();
  const testing = new RegexRunner("a", worker, 1000).test(new Uint8Array());
  answer(new Uint8Array([1, 0]));
  expect(await testing).toEqual(new Uint8Array([1, 0]));
  await vi.advanceTimersByTimeAsync(5000);
  expect(worker.terminate).not.toHaveBeenCalled();
});

it("ends the worker when a batch takes too long", async () => {
  const { worker } = fakeWorker();
  const testing = new RegexRunner("(a+)+$", worker, 1000).test(new Uint8Array());
  const failed = expect(testing).rejects.toBeInstanceOf(TooSlow);
  await vi.advanceTimersByTimeAsync(1001);
  await failed;
  expect(worker.terminate).toHaveBeenCalled();
});

it("ends the worker when a newer filter replaces it", async () => {
  const { worker } = fakeWorker();
  const runner = new RegexRunner("a", worker, 1000);
  const testing = runner.test(new Uint8Array());
  runner.stop();
  await expect(testing).rejects.toBeInstanceOf(Cancelled);
  expect(worker.terminate).toHaveBeenCalled();
});
