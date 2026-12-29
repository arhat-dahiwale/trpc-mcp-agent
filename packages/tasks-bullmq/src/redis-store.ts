import {
  assertValidTaskQuota,
  assertValidTtl,
  DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL,
  DEFAULT_RETENTION_MS,
  INTERRUPTED_FAILURE,
  principalKey,
  TaskQuotaExceededError,
  type ClaimedTask,
  type CreateTaskParams,
  type HeartbeatResult,
  type ReconcileResult,
  type TaskOutcome,
  type TaskStatus,
  type TaskStore,
  type TaskView,
  type ToolCallResult,
  type WorkerLease,
} from "@trpc-mcp/core";

/**
 * The two Redis commands the store needs. An `ioredis` client satisfies it;
 * so does anything else with the same shape. Single Redis instance only:
 * the scripts touch keys they do not declare (task hashes found by the
 * reconcile batch, the per-principal index), which Redis Cluster forbids.
 * @experimental
 */
export interface RedisLike {
  eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>;
  hgetall(key: string): Promise<Record<string, string>>;
}

/** @experimental */
export interface RedisTaskStoreOptions {
  redis: RedisLike;
  /** Key prefix. Default `trpc-mcp:tasks:`. */
  prefix?: string;
  /**
   * How long a finished task stays readable, ms. Default 1 hour. Rounded down
   * to whole milliseconds; the constructor throws a `RangeError` unless it is
   * finite and from 0 to `Number.MAX_SAFE_INTEGER`.
   */
  retentionMs?: number;
  /**
   * Task id factory. Default `crypto.randomUUID()`. Ids are BullMQ job ids:
   * they must match `[A-Za-z0-9_-]{1,128}` and must not be an integer such
   * as `"123"`, which BullMQ refuses (`"007"` is fine).
   */
  createTaskId?: () => string;
  /**
   * Working tasks one principal may own at a time; `create` throws
   * `TaskQuotaExceededError` beyond it. Checked atomically in Redis, so it
   * holds across server instances. Default 10; `Infinity` turns it off.
   */
  maxActiveTasksPerPrincipal?: number;
  /**
   * Working-set entries one reconcile script visits (the ZSCAN COUNT hint).
   * A pass runs one short script per batch, so Redis serves other clients in
   * between. Default 100.
   */
  reconcileBatchSize?: number;
}

const DEFAULT_RECONCILE_BATCH_SIZE = 100;

// All times come from Redis (TIME), so every process shares one clock.
// Each principal has an index of its working tasks, `{prefix}owner:{sha1(owner key)}`,
// scored by each task's deadline, so tasks whose TTL passed drop out of the count.
const LUA_PRELUDE = `
local function now_ms()
  local t = redis.call('TIME')
  return tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
end
local function owner_index(prefix, owner)
  return prefix .. 'owner:' .. redis.sha1hex(owner)
end
local function terminate(key, status, now, retention)
  local created = tonumber(redis.call('HGET', key, 'createdAt'))
  local ttl = tonumber(redis.call('HGET', key, 'ttlMs'))
  local newTtl = math.max(ttl, now - created + retention)
  redis.call('HSET', key, 'status', status, 'lastUpdatedAt', now, 'ttlMs', newTtl)
  redis.call('HDEL', key, 'input', 'leaseExpiresAt')
  redis.call('PEXPIREAT', key, created + newTtl)
end
`;

// KEYS: task, working-set. ARGV: id, owner, tool, toolType, input, principal, ttlMs,
// pollIntervalMs|'', prefix, maxActive|''. Returns the stored hash (HGETALL, read in the
// same script, so a very short TTL cannot expire it before the caller sees it), or -1
// when the quota is reached.
const CREATE = `${LUA_PRELUDE}
if redis.call('EXISTS', KEYS[1]) == 1 then return redis.error_reply('task id collision') end
local now = now_ms()
local owned = owner_index(ARGV[9], ARGV[2])
redis.call('ZREMRANGEBYSCORE', owned, '-inf', now)
if ARGV[10] ~= '' and redis.call('ZCARD', owned) >= tonumber(ARGV[10]) then return -1 end
local deadline = now + tonumber(ARGV[7])
redis.call('HSET', KEYS[1], 'id', ARGV[1], 'owner', ARGV[2], 'tool', ARGV[3], 'toolType', ARGV[4],
  'input', ARGV[5], 'principal', ARGV[6], 'status', 'working', 'createdAt', now, 'lastUpdatedAt', now,
  'ttlMs', ARGV[7], 'cancelRequested', '0', 'lastCheckAt', now)
if ARGV[8] ~= '' then redis.call('HSET', KEYS[1], 'pollIntervalMs', ARGV[8]) end
redis.call('PEXPIREAT', KEYS[1], deadline)
redis.call('ZADD', KEYS[2], now, ARGV[1])
redis.call('ZADD', owned, deadline, ARGV[1])
-- The index lives as long as its longest task, so idle principals leave nothing behind.
local pttl = redis.call('PTTL', owned)
if pttl < 0 or now + pttl < deadline then redis.call('PEXPIREAT', owned, deadline) end
return redis.call('HGETALL', KEYS[1])
`;

// KEYS: task, working-set. ARGV: id, owner, retention, prefix
const CANCEL = `${LUA_PRELUDE}
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
if redis.call('HGET', KEYS[1], 'owner') ~= ARGV[2] then return 0 end
if redis.call('HGET', KEYS[1], 'status') ~= 'working' then return 1 end
local now = now_ms()
redis.call('HSET', KEYS[1], 'cancelRequested', '1', 'lastUpdatedAt', now)
local claimed = redis.call('HGET', KEYS[1], 'claimedBy')
if (not claimed) or redis.call('HGET', KEYS[1], 'toolType') == 'query' then
  terminate(KEYS[1], 'cancelled', now, tonumber(ARGV[3]))
  redis.call('ZREM', KEYS[2], ARGV[1])
  redis.call('ZREM', owner_index(ARGV[4], ARGV[2]), ARGV[1])
else
  redis.call('HSET', KEYS[1], 'statusMessage', 'Cancellation requested')
end
return 1
`;

// KEYS: task. ARGV: worker, leaseMs
const CLAIM = `${LUA_PRELUDE}
if redis.call('EXISTS', KEYS[1]) == 0 then return false end
if redis.call('HGET', KEYS[1], 'status') ~= 'working' then return false end
if redis.call('HGET', KEYS[1], 'claimedBy') then return false end
local now = now_ms()
redis.call('HSET', KEYS[1], 'claimedBy', ARGV[1], 'leaseExpiresAt', now + tonumber(ARGV[2]), 'lastUpdatedAt', now)
return redis.call('HMGET', KEYS[1], 'tool', 'toolType', 'input', 'principal')
`;

// KEYS: task. ARGV: worker, leaseMs, hasMessage ('1'|'0'), message
const HEARTBEAT = `${LUA_PRELUDE}
if redis.call('EXISTS', KEYS[1]) == 0 then return 'lost' end
if redis.call('HGET', KEYS[1], 'claimedBy') ~= ARGV[1] then return 'lost' end
local status = redis.call('HGET', KEYS[1], 'status')
if status == 'cancelled' then return 'cancel-requested' end
if status ~= 'working' then return 'lost' end
local now = now_ms()
local lease = tonumber(redis.call('HGET', KEYS[1], 'leaseExpiresAt'))
if lease and now > lease then return 'lost' end
redis.call('HSET', KEYS[1], 'leaseExpiresAt', now + tonumber(ARGV[2]))
local requested = redis.call('HGET', KEYS[1], 'cancelRequested') == '1'
if ARGV[3] == '1' and not requested then
  redis.call('HSET', KEYS[1], 'statusMessage', ARGV[4], 'lastUpdatedAt', now)
end
if requested then return 'cancel-requested' end
return 'ok'
`;

// KEYS: task, working-set. ARGV: id, worker, status, field|'', payload, message, retention, prefix
const SETTLE = `${LUA_PRELUDE}
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
if redis.call('HGET', KEYS[1], 'status') ~= 'working' then return 0 end
if redis.call('HGET', KEYS[1], 'claimedBy') ~= ARGV[2] then return 0 end
local now = now_ms()
local lease = tonumber(redis.call('HGET', KEYS[1], 'leaseExpiresAt'))
if lease and now > lease then return 0 end
if ARGV[4] ~= '' then redis.call('HSET', KEYS[1], ARGV[4], ARGV[5]) end
redis.call('HSET', KEYS[1], 'statusMessage', ARGV[6])
terminate(KEYS[1], ARGV[3], now, tonumber(ARGV[7]))
redis.call('ZREM', KEYS[2], ARGV[1])
redis.call('ZREM', owner_index(ARGV[8], redis.call('HGET', KEYS[1], 'owner')), ARGV[1])
return 1
`;

// One bounded batch of a reconcile pass: ZSCAN the working set from a cursor
// instead of reading all of it, so no single script blocks Redis for long.
// KEYS: working-set. ARGV: task-key-prefix, unclaimedAfterMs, retention, failureJson,
// failureMessage, cursor, batchSize, prefix. Returns { nextCursor, unclaimed, interrupted, expired, scanned }.
const RECONCILE = `${LUA_PRELUDE}
local page = redis.call('ZSCAN', KEYS[1], ARGV[6], 'COUNT', ARGV[7])
local entries = page[2]
local unclaimed, interrupted, expired, scanned = {}, {}, 0, 0
local now = now_ms()
for i = 1, #entries, 2 do
  local id = entries[i]
  local key = ARGV[1] .. id
  scanned = scanned + 1
  if redis.call('EXISTS', key) == 0 then
    -- ZSCAN may return an id twice: count only the removal that happened.
    expired = expired + redis.call('ZREM', KEYS[1], id)
  elseif redis.call('HGET', key, 'status') ~= 'working' then
    redis.call('ZREM', KEYS[1], id)
  elseif not redis.call('HGET', key, 'claimedBy') then
    if now - tonumber(redis.call('HGET', key, 'lastCheckAt')) >= tonumber(ARGV[2]) then
      redis.call('HSET', key, 'lastCheckAt', now)
      table.insert(unclaimed, id)
    end
  else
    local lease = tonumber(redis.call('HGET', key, 'leaseExpiresAt'))
    if lease and now > lease then
      redis.call('HSET', key, 'failure', ARGV[4], 'statusMessage', ARGV[5])
      terminate(key, 'failed', now, tonumber(ARGV[3]))
      redis.call('ZREM', KEYS[1], id)
      redis.call('ZREM', owner_index(ARGV[8], redis.call('HGET', key, 'owner')), id)
      table.insert(interrupted, id)
    end
  end
end
return { page[1], unclaimed, interrupted, expired, scanned }
`;

const TASK_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Plain ids only, never a key pattern. Also refuses what BullMQ refuses as a
 * custom job id, a string that is an integer (bullmq 6.5.4: `job.js`, "Custom
 * Id cannot be integers", and `queue.js` for "0"): such a task could be
 * stored but never submitted. The pattern already excludes ":".
 */
function isTaskId(taskId: string): boolean {
  return TASK_ID_PATTERN.test(taskId) && `${Number.parseInt(taskId, 10)}` !== taskId;
}

/** The tool error the MCP adapter answers for a result it cannot serialize. */
const UNSERIALIZABLE_RESULT = {
  code: "INTERNAL",
  message: "The tool result could not be serialized.",
} as const;

/**
 * The JSON to store for `result`, or that of the fixed tool error when JSON
 * cannot hold its data (a BigInt, a cycle, a throwing `toJSON`, a function).
 * Throwing instead would leave the finished task to end "Task interrupted".
 */
function storedResult(result: ToolCallResult): { json: string; ok: boolean } {
  const opaque =
    result.ok && (typeof result.data === "function" || typeof result.data === "symbol");
  if (!opaque) {
    try {
      return { json: JSON.stringify(result), ok: result.ok };
    } catch {
      // Below.
    }
  }
  const replacement: ToolCallResult = {
    ok: false,
    error: { ...UNSERIALIZABLE_RESULT },
    durationMs: result.durationMs,
  };
  return { json: JSON.stringify(replacement), ok: false };
}

/**
 * Redis-backed `TaskStore`: survives server and worker restarts (as long as
 * Redis itself persists; run it with AOF or RDB). Every state change is one
 * Lua script, so create (with its quota check), claim, heartbeat, settle and
 * cancel are atomic and use the Redis clock. Expiry uses native key expiry;
 * `reconcile` walks the working set in bounded ZSCAN batches.
 * @experimental
 */
export class RedisTaskStore implements TaskStore {
  readonly #redis: RedisLike;
  readonly #prefix: string;
  readonly #retentionMs: number;
  readonly #createTaskId: () => string;
  readonly #maxActive: number;
  readonly #batchSize: number;

  constructor(options: RedisTaskStoreOptions) {
    this.#redis = options.redis;
    this.#prefix = options.prefix ?? "trpc-mcp:tasks:";
    const retentionMs = options.retentionMs ?? DEFAULT_RETENTION_MS;
    // PEXPIREAT takes whole milliseconds, and a Lua script that fails keeps the
    // writes it already made, so an unusable value must never reach a script.
    if (!Number.isFinite(retentionMs) || retentionMs < 0 || retentionMs > Number.MAX_SAFE_INTEGER) {
      throw new RangeError(
        "retentionMs must be a finite number from 0 to Number.MAX_SAFE_INTEGER.",
      );
    }
    this.#retentionMs = Math.floor(retentionMs);
    this.#createTaskId = options.createTaskId ?? (() => globalThis.crypto.randomUUID());
    this.#maxActive = options.maxActiveTasksPerPrincipal ?? DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL;
    assertValidTaskQuota(this.#maxActive);
    this.#batchSize = options.reconcileBatchSize ?? DEFAULT_RECONCILE_BATCH_SIZE;
    if (!Number.isSafeInteger(this.#batchSize) || this.#batchSize < 1) {
      throw new RangeError("reconcileBatchSize must be a positive integer.");
    }
  }

  #key(taskId: string): string {
    return `${this.#prefix}task:${taskId}`;
  }

  get #working(): string {
    return `${this.#prefix}working`;
  }

  async #read(taskId: string): Promise<Record<string, string> | undefined> {
    if (!isTaskId(taskId)) return undefined;
    const fields = await this.#redis.hgetall(this.#key(taskId));
    return fields.id === undefined ? undefined : fields;
  }

  #view(fields: Record<string, string>): TaskView {
    const view: TaskView = {
      taskId: fields.id as string,
      tool: fields.tool as string,
      status: fields.status as TaskStatus,
      createdAt: new Date(Number(fields.createdAt)).toISOString(),
      lastUpdatedAt: new Date(Number(fields.lastUpdatedAt)).toISOString(),
      ttlMs: Number(fields.ttlMs),
    };
    if (fields.statusMessage !== undefined) view.statusMessage = fields.statusMessage;
    if (fields.pollIntervalMs !== undefined) view.pollIntervalMs = Number(fields.pollIntervalMs);
    if (fields.result !== undefined) view.result = JSON.parse(fields.result) as ToolCallResult;
    if (fields.failure !== undefined)
      view.failure = JSON.parse(fields.failure) as TaskView["failure"];
    return view;
  }

  async create(params: CreateTaskParams): Promise<TaskView> {
    assertValidTtl(params.ttlMs);
    // Larger deadlines are not integers Redis accepts: the hash would stay without expiry.
    if (params.ttlMs > Number.MAX_SAFE_INTEGER) {
      throw new RangeError("Task ttlMs must not exceed Number.MAX_SAFE_INTEGER.");
    }
    // It is rounded down below, and a TTL of 0 would delete the new hash at once.
    if (params.ttlMs < 1) {
      throw new RangeError("Task ttlMs must be at least 1 ms with RedisTaskStore.");
    }
    const taskId = this.#createTaskId();
    if (!isTaskId(taskId)) {
      throw new Error("Task ids must match [A-Za-z0-9_-]{1,128} and must not be an integer.");
    }
    const created = await this.#redis.eval(
      CREATE,
      2,
      this.#key(taskId),
      this.#working,
      taskId,
      principalKey(params.principal),
      params.tool,
      params.toolType,
      JSON.stringify(params.input ?? null),
      JSON.stringify(params.principal),
      Math.floor(params.ttlMs),
      params.pollIntervalMs !== undefined ? Math.floor(params.pollIntervalMs) : "",
      this.#prefix,
      this.#maxActive === Number.POSITIVE_INFINITY ? "" : this.#maxActive,
    );
    if (!Array.isArray(created)) {
      if (Number(created) === -1) throw new TaskQuotaExceededError(this.#maxActive);
      throw new Error("Task was not stored.");
    }
    const fields: Record<string, string> = {};
    for (let i = 0; i + 1 < created.length; i += 2) {
      fields[String(created[i])] = String(created[i + 1]);
    }
    if (fields.id !== taskId) throw new Error("Task was not stored.");
    return this.#view(fields);
  }

  async get(taskId: string, ownerKey: string): Promise<TaskView | undefined> {
    const fields = await this.#read(taskId);
    return fields !== undefined && fields.owner === ownerKey ? this.#view(fields) : undefined;
  }

  async exists(taskId: string, ownerKey: string): Promise<boolean> {
    return (await this.get(taskId, ownerKey)) !== undefined;
  }

  async cancel(taskId: string, ownerKey: string): Promise<boolean> {
    if (!isTaskId(taskId)) return false;
    const done = await this.#redis.eval(
      CANCEL,
      2,
      this.#key(taskId),
      this.#working,
      taskId,
      ownerKey,
      this.#retentionMs,
      this.#prefix,
    );
    return Number(done) === 1;
  }

  async claim(taskId: string, lease: WorkerLease): Promise<ClaimedTask | undefined> {
    if (!isTaskId(taskId)) return undefined;
    const row = (await this.#redis.eval(
      CLAIM,
      1,
      this.#key(taskId),
      lease.workerId,
      Math.floor(lease.leaseMs),
    )) as [string, string, string | null, string] | null;
    if (row === null || !Array.isArray(row)) return undefined;
    const [tool, toolType, input, principal] = row;
    return {
      taskId,
      tool,
      toolType: toolType as ClaimedTask["toolType"],
      input: input === null ? undefined : (JSON.parse(input) as unknown),
      principal: JSON.parse(principal) as ClaimedTask["principal"],
    };
  }

  async heartbeat(
    taskId: string,
    lease: WorkerLease,
    patch?: { statusMessage?: string },
  ): Promise<HeartbeatResult> {
    if (!isTaskId(taskId)) return "lost";
    const state = await this.#redis.eval(
      HEARTBEAT,
      1,
      this.#key(taskId),
      lease.workerId,
      Math.floor(lease.leaseMs),
      patch?.statusMessage !== undefined ? "1" : "0",
      patch?.statusMessage ?? "",
    );
    return state as HeartbeatResult;
  }

  async settle(taskId: string, lease: WorkerLease, outcome: TaskOutcome): Promise<boolean> {
    if (!isTaskId(taskId)) return false;
    let status: TaskStatus;
    let field = "";
    let payload = "";
    let message: string;
    if (outcome.kind === "completed") {
      status = "completed";
      field = "result";
      const stored = storedResult(outcome.result);
      payload = stored.json;
      message = stored.ok ? "Completed" : "Completed with a tool error";
    } else if (outcome.kind === "cancelled") {
      status = "cancelled";
      message = "Cancelled";
    } else {
      status = "failed";
      field = "failure";
      payload = JSON.stringify({ code: outcome.code, message: outcome.message });
      message = outcome.message;
    }
    const done = await this.#redis.eval(
      SETTLE,
      2,
      this.#key(taskId),
      this.#working,
      taskId,
      lease.workerId,
      status,
      field,
      payload,
      message,
      this.#retentionMs,
      this.#prefix,
    );
    return Number(done) === 1;
  }

  /**
   * One pass over the working set in batches of about `reconcileBatchSize`
   * ids: one short Lua script per batch, driven by a ZSCAN cursor, never a
   * read of the whole set. Ids added during the pass may be visited in the
   * next one.
   */
  async reconcile(opts: { unclaimedAfterMs: number }): Promise<ReconcileResult> {
    const result: ReconcileResult = { unclaimed: [], interrupted: [], expired: 0 };
    let cursor = "0";
    do {
      const [next, unclaimed, interrupted, expired] = (await this.#redis.eval(
        RECONCILE,
        1,
        this.#working,
        `${this.#prefix}task:`,
        Math.floor(opts.unclaimedAfterMs),
        this.#retentionMs,
        JSON.stringify(INTERRUPTED_FAILURE),
        INTERRUPTED_FAILURE.message,
        cursor,
        this.#batchSize,
        this.#prefix,
      )) as [string | number, string[], string[], number, number];
      result.unclaimed.push(...unclaimed);
      result.interrupted.push(...interrupted);
      result.expired += Number(expired);
      cursor = String(next);
    } while (cursor !== "0");
    // ZSCAN can return an id twice; re-submitting is harmless, but report each once.
    result.unclaimed = [...new Set(result.unclaimed)];
    return result;
  }
}
