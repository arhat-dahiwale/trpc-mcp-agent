/**
 * Per-principal task quota (run 3; reports/run-2/SECURITY_REVIEW.md S6).
 * A principal may own at most `maxActiveTasksPerPrincipal` working tasks at
 * a time; finished, cancelled and expired tasks do not count.
 */

/**
 * Default number of working tasks one principal may own at a time.
 * @experimental
 */
export const DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL = 10;

/**
 * Thrown by `TaskStore.create` when the principal already owns the maximum
 * number of working tasks. The message is fixed text that is safe to show to
 * the caller; adapters answer with the `TOO_MANY_REQUESTS` tool error.
 * @experimental
 */
export class TaskQuotaExceededError extends Error {
  override readonly name = "TaskQuotaExceededError";
  /** The quota that was reached. */
  readonly limit: number;

  constructor(limit: number) {
    super(taskQuotaMessage(limit));
    this.limit = limit;
  }
}

/**
 * The caller-facing message for a reached quota.
 * @experimental
 */
export function taskQuotaMessage(limit: number): string {
  return `Task quota reached: at most ${limit} active tasks per caller. Wait for one to finish or cancel one, then try again.`;
}

/**
 * Throws a `RangeError` unless `limit` is a positive integer or `Infinity`
 * (no quota).
 * @experimental
 */
export function assertValidTaskQuota(limit: number): void {
  if (limit !== Number.POSITIVE_INFINITY && (!Number.isSafeInteger(limit) || limit < 1)) {
    throw new RangeError("maxActiveTasksPerPrincipal must be a positive integer or Infinity.");
  }
}
