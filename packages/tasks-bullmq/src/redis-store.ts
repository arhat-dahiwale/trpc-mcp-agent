import {
  assertValidTtl,
  DEFAULT_RETENTION_MS,
  INTERRUPTED_FAILURE,
  principalKey,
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
 * the reconcile script touches keys it does not declare, which Redis Cluster
 * forbids.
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
  /** How long a finished task stays readable, ms. Default 1 hour. */
  retentionMs?: number;
  /** Task id factory. Default `crypto.randomUUID()`. Ids must match `[A-Za-z0-9_-]+` (they are BullMQ job ids). */
  createTaskId?: () => string;
}

// All times come from Redis (TIME), so every process shares one clock.
const LUA_PRELUDE = `
local function now_ms()
  local t = redis.call('TIME')
  return tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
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

// KEYS: task, working-set. ARGV: id, owner, tool, toolType, input, principal, ttlMs, pollIntervalMs|''
const CREATE = `${LUA_PRELUDE}
if redis.call('EXISTS', KEYS[1]) == 1 then return redis.error_reply('task id collision') end
local now = now_ms()
redis.call('HSET', KEYS[1], 'id', ARGV[1], 'owner', ARGV[2], 'tool', ARGV[3], 'toolType', ARGV[4],
  'input', ARGV[5], 'principal', ARGV[6], 'status', 'working', 'createdAt', now, 'lastUpdatedAt', now,
  'ttlMs', ARGV[7], 'cancelRequested', '0', 'lastCheckAt', now)
if ARGV[8] ~= '' then redis.call('HSET', KEYS[1], 'pollIntervalMs', ARGV[8]) end
redis.call('PEXPIREAT', KEYS[1], now + tonumber(ARGV[7]))
redis.call('ZADD', KEYS[2], now, ARGV[1])
return now
`;

// KEYS: task, working-set. ARGV: id, owner, retention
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

// KEYS: task, working-set. ARGV: id, worker, status, field|'', payload, message, retention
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
return 1
`;

// KEYS: working-set. ARGV: task-key-prefix, unclaimedAfterMs, retention, failureJson, failureMessage
const RECONCILE = `${LUA_PRELUDE}
local ids = redis.call('ZRANGE', KEYS[1], 0, -1)
local unclaimed, interrupted, expired = {}, {}, 0
local now = now_ms()
for _, id in ipairs(ids) do
  local key = ARGV[1] .. id
  if redis.call('EXISTS', key) == 0 then
    redis.call('ZREM', KEYS[1], id)
    expired = expired + 1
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
      table.insert(interrupted, id)
    end
  end
end
return { unclaimed, interrupted, expired }
`;

const TASK_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Redis-backed `TaskStore`: survives server and worker restarts (as long as
 * Redis itself persists; run it with AOF or RDB). Every state change is one
 * Lua script, so claim, heartbeat, settle and cancel are atomic and use the
 * Redis clock. Expiry uses native key expiry.
 * @experimental
 */
export class RedisTaskStore implements TaskStore {
  readonly #redis: RedisLike;
  readonly #prefix: string;
  readonly #retentionMs: number;
  readonly #createTaskId: () => string;

  constructor(options: RedisTaskStoreOptions) {
    this.#redis = options.redis;
    this.#prefix = options.prefix ?? "trpc-mcp:tasks:";
    this.#retentionMs = options.retentionMs ?? DEFAULT_RETENTION_MS;
    this.#createTaskId = options.createTaskId ?? (() => globalThis.crypto.randomUUID());
  }

  #key(taskId: string): string {
    return `${this.#prefix}task:${taskId}`;
  }

  get #working(): string {
    return `${this.#prefix}working`;
  }

  async #read(taskId: string): Promise<Record<string, string> | undefined> {
    if (!TASK_ID_PATTERN.test(taskId)) return undefined;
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
    const taskId = this.#createTaskId();
    if (!TASK_ID_PATTERN.test(taskId)) throw new Error("Task ids must match [A-Za-z0-9_-]+.");
    await this.#redis.eval(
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
    );
    const fields = await this.#read(taskId);
    if (fields === undefined) throw new Error("Task was not stored.");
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
    if (!TASK_ID_PATTERN.test(taskId)) return false;
    const done = await this.#redis.eval(
      CANCEL,
      2,
      this.#key(taskId),
      this.#working,
      taskId,
      ownerKey,
      this.#retentionMs,
    );
    return Number(done) === 1;
  }

  async claim(taskId: string, lease: WorkerLease): Promise<ClaimedTask | undefined> {
    if (!TASK_ID_PATTERN.test(taskId)) return undefined;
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
    if (!TASK_ID_PATTERN.test(taskId)) return "lost";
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
    if (!TASK_ID_PATTERN.test(taskId)) return false;
    let status: TaskStatus;
    let field = "";
    let payload = "";
    let message: string;
    if (outcome.kind === "completed") {
      status = "completed";
      field = "result";
      payload = JSON.stringify(outcome.result);
      message = outcome.result.ok ? "Completed" : "Completed with a tool error";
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
    );
    return Number(done) === 1;
  }

  async reconcile(opts: { unclaimedAfterMs: number }): Promise<ReconcileResult> {
    const [unclaimed, interrupted, expired] = (await this.#redis.eval(
      RECONCILE,
      1,
      this.#working,
      `${this.#prefix}task:`,
      Math.floor(opts.unclaimedAfterMs),
      this.#retentionMs,
      JSON.stringify(INTERRUPTED_FAILURE),
      INTERRUPTED_FAILURE.message,
    )) as [string[], string[], number];
    return { unclaimed, interrupted, expired: Number(expired) };
  }
}
