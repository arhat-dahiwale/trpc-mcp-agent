import { Queue, Worker, type ConnectionOptions } from "bullmq";
import type { TaskExecutor, TaskRunner } from "@trpc-mcp/core";

/** @experimental */
export interface BullMqTaskExecutorOptions {
  /**
   * BullMQ connection. With an `ioredis` instance, workers need
   * `maxRetriesPerRequest: null` (BullMQ requirement).
   */
  connection: ConnectionOptions;
  /** Queue name. Default `trpc-mcp-tasks`. */
  queueName?: string;
  /** BullMQ key prefix. Default BullMQ's (`bull`). */
  prefix?: string;
  /** Jobs per worker at the same time. Default 4. */
  concurrency?: number;
  /** Worker errors (connection problems). Default: ignored. */
  onError?: (error: Error) => void;
}

/**
 * The only thing on the queue. Inputs and principals stay in the task store.
 * @experimental
 */
export interface TaskJobData {
  taskId: string;
}

/**
 * BullMQ `TaskExecutor`. Jobs carry only `{ taskId }`, use `jobId = taskId`
 * (re-submitting a waiting task is a no-op) and `attempts: 1`. Stalled jobs
 * are not recovered (`maxStalledCount: 0`); even if BullMQ delivered one
 * twice, `TaskStore.claim` refuses the second run (no automatic retries, D6).
 *
 * `submit` replaces a failed job with the same id. A job can fail before its
 * task is claimed (the claim rejected, or the worker died first), and BullMQ
 * ignores `add` while the failed job exists, so the reconciler could never
 * re-submit that task. Replacing it is safe for the same reason as above:
 * a task that was claimed is never claimed again.
 *
 * Verified against bullmq 6.5.4 types: `Queue.add(name, data, { jobId,
 * attempts, removeOnComplete, removeOnFail })`, `Queue.getJobState(jobId)`,
 * `Queue.remove(jobId)`, `Worker(name, processor, { connection, concurrency,
 * maxStalledCount, prefix })`.
 * @experimental
 */
export class BullMqTaskExecutor implements TaskExecutor {
  readonly #options: BullMqTaskExecutorOptions;
  readonly #queueName: string;
  #queue: Queue<TaskJobData> | undefined;
  #worker: Worker<TaskJobData> | undefined;

  constructor(options: BullMqTaskExecutorOptions) {
    this.#options = options;
    this.#queueName = options.queueName ?? "trpc-mcp-tasks";
  }

  #getQueue(): Queue<TaskJobData> {
    this.#queue ??= new Queue<TaskJobData>(this.#queueName, {
      connection: this.#options.connection,
      ...(this.#options.prefix !== undefined ? { prefix: this.#options.prefix } : {}),
    });
    return this.#queue;
  }

  async submit(taskId: string): Promise<void> {
    const queue = this.#getQueue();
    // A failed job would turn this `add` into a no-op (BullMQ keeps failed jobs
    // and skips duplicate ids), leaving an unclaimed task `working` until its TTL.
    if ((await queue.getJobState(taskId)) === "failed") await queue.remove(taskId);
    await queue.add(
      "task",
      { taskId },
      { jobId: taskId, attempts: 1, removeOnComplete: true, removeOnFail: { count: 1000 } },
    );
  }

  async start(run: TaskRunner): Promise<void> {
    if (this.#worker !== undefined) return;
    this.#worker = new Worker<TaskJobData>(
      this.#queueName,
      async (job) => {
        await run(job.data.taskId);
      },
      {
        connection: this.#options.connection,
        concurrency: this.#options.concurrency ?? 4,
        maxStalledCount: 0,
        ...(this.#options.prefix !== undefined ? { prefix: this.#options.prefix } : {}),
      },
    );
    this.#worker.on("error", (error) => this.#options.onError?.(error));
    await this.#worker.waitUntilReady();
  }

  async stop(opts: { drain?: boolean } = {}): Promise<void> {
    // Worker.close() waits for active jobs unless forced.
    await this.#worker?.close(opts.drain !== true);
    this.#worker = undefined;
    await this.#queue?.close();
    this.#queue = undefined;
  }
}
