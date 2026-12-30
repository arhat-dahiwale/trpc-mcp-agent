import type { TaskExecutor, TaskRunner } from "./types.js";

/** @experimental */
export interface InProcessTaskExecutorOptions {
  /** Tasks run at the same time. Default 4. */
  concurrency?: number;
}

/**
 * Runs tasks in this process, off the request that created them. Not
 * restart-safe: queued and running tasks are lost when the process exits
 * (the reconciler then marks claimed ones `failed`, "Task interrupted", if
 * the store survives).
 * @experimental
 */
export class InProcessTaskExecutor implements TaskExecutor {
  readonly #queue: string[] = [];
  readonly #active = new Set<Promise<void>>();
  readonly #concurrency: number;
  #run: TaskRunner | undefined;
  #stopped = false;
  #idle: Array<() => void> = [];

  constructor(options: InProcessTaskExecutorOptions = {}) {
    this.#concurrency = Math.max(1, options.concurrency ?? 4);
  }

  async submit(taskId: string): Promise<void> {
    if (this.#stopped) throw new Error("Task executor is stopped.");
    this.#queue.push(taskId);
    // Never run inside the caller's request: schedule on a later macrotask.
    setTimeout(() => this.#pump(), 0);
  }

  async start(run: TaskRunner): Promise<void> {
    this.#run = run;
    this.#stopped = false;
    setTimeout(() => this.#pump(), 0);
  }

  async stop(opts: { drain?: boolean } = {}): Promise<void> {
    if (opts.drain === true && this.#run !== undefined) await this.idle();
    this.#stopped = true;
    this.#queue.length = 0;
    await Promise.allSettled([...this.#active]);
    this.#run = undefined;
  }

  /** Resolves when nothing is queued or running. For tests. */
  async idle(): Promise<void> {
    if (this.#queue.length === 0 && this.#active.size === 0) return;
    await new Promise<void>((resolve) => this.#idle.push(resolve));
  }

  #pump(): void {
    const run = this.#run;
    if (run === undefined || this.#stopped) return;
    while (this.#active.size < this.#concurrency && this.#queue.length > 0) {
      const taskId = this.#queue.shift() as string;
      const job: Promise<void> = run(taskId)
        .catch(() => undefined)
        .finally(() => {
          this.#active.delete(job);
          this.#pump();
          if (this.#queue.length === 0 && this.#active.size === 0) {
            const waiters = this.#idle;
            this.#idle = [];
            for (const resolve of waiters) resolve();
          }
        });
      this.#active.add(job);
    }
  }
}
