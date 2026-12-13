import type { RegexReply, RegexRequest } from "./protocol";

export class TooSlow extends Error {}
export class Cancelled extends Error {}

/** The parts of Worker used here, so tests can pass a stand-in. */
export type WorkerLike = {
  postMessage(message: RegexRequest, options?: { transfer: Transferable[] }): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<RegexReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
};

/** Sends batches of lines to a regex worker, and ends it if a batch takes too long. */
export class RegexRunner {
  private worker: WorkerLike;
  private limit: number;
  private fail: (reason: Error) => void = () => {};

  constructor(pattern: string, worker: WorkerLike, limit: number) {
    this.worker = worker;
    this.limit = limit;
    worker.postMessage({ pattern });
  }

  test(packed: Uint8Array<ArrayBuffer>): Promise<RegexReply> {
    return new Promise<RegexReply>((resolve, reject) => {
      const timer = setTimeout(() => this.stop(new TooSlow()), this.limit);
      this.fail = (reason) => {
        clearTimeout(timer);
        reject(reason);
      };
      this.worker.onmessage = ({ data }) => {
        clearTimeout(timer);
        resolve(data);
      };
      this.worker.onerror = (event) => this.stop(new Error(event.message));
      this.worker.postMessage({ packed }, { transfer: [packed.buffer] });
    });
  }

  /** Ends the worker. A batch still being tested is rejected. */
  stop(reason: Error = new Cancelled()): void {
    this.worker.terminate();
    this.fail(reason);
  }
}
