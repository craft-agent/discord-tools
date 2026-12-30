import { ToolError } from "../errors"
import { BudgetSpent, createDiscordClient, type DiscordClientOptions } from "./client"
import { ingestUsers, type IngestCounts } from "./ingest"
import { getMeta, inTransaction, openMirrorForIngest, openMirrorForWrite, setMeta, type Mirror } from "./mirror"
import { ACCOUNT_ID_META } from "./mirror-meta"
import { blockRetryAt, clearBlock, isBlockWaiting, readBlock, recordBlock, type SyncBlock } from "./sync-block"
import {
  checkAbort,
  isChannelUnchanged,
  MAX_RECHECK_CHANNELS,
  needsRecheck,
  syncChannel,
  type SyncContext,
} from "./sync-channels"
import { isIdentityMismatch, verifySyncIdentity } from "./sync-identity"
import { readSyncList, type SyncList } from "./sync-list"
import { acquireSyncLock } from "./sync-lock"
import { selectChannels } from "./sync-selection"
import {
  LAST_SYNC_AT_META,
  SYNC_ERROR_META,
  SYNC_FINISHED_AT_META,
  SYNC_OFFSET_META,
  SYNC_STARTED_AT_META,
  SYNC_STATUS_META,
  type SyncResult,
  type SyncStatus,
} from "./sync-status"

export type { SyncResult } from "./sync-status"
export const MAX_SYNC_REQUESTS = 60

/** Error codes that end a channel or the run as partial instead of failing it. */
const PARTIAL_ERROR_CODES = ["forbidden", "not_found", "upstream_error", "rate_limited"]

/** `ignoreBlock` sends requests even while the wait after a block still lasts. */
type SyncOptions = DiscordClientOptions & { signal?: AbortSignal; ignoreBlock?: boolean }

/** Ends a result as blocked, whatever it had noted before; its counts stay. */
function markBlocked(result: SyncResult, block: SyncBlock): void {
  result.status = "blocked"
  result.reason = "blocked"
  result.block = { since: block.since, retryAt: blockRetryAt(block) }
}

/** Stamps how a run ended; only a complete one moves `LAST_SYNC_AT_META`. */
function storeOutcome(mirror: Mirror, status: SyncStatus, error: string | null, now: () => number): void {
  inTransaction(mirror, () =>
    setMeta(mirror, {
      [SYNC_STATUS_META]: status,
      [SYNC_ERROR_META]: error,
      [SYNC_FINISHED_AT_META]: now(),
      ...(status === "complete" ? { [LAST_SYNC_AT_META]: now() } : {}),
    }),
  )
}

/**
 * Stamps a refusal at the identity check in a mirror that is already set up.
 * It never creates or migrates one, and one that cannot be opened or written
 * is left as it is, so the run's own outcome stands.
 */
function storeInExistingMirror(path: string, status: SyncStatus, error: string | null, now: () => number): void {
  try {
    const mirror = openMirrorForIngest(path)
    try {
      storeOutcome(mirror, status, error, now)
    } finally {
      mirror.close()
    }
  } catch {}
}

/** Runs one bounded, account-locked sync. All counters include only committed ingest work. */
export async function runSync(options: SyncOptions): Promise<SyncResult> {
  checkAbort(options.signal)
  const list = await readSyncList(options.paths)
  const release = acquireSyncLock(options.paths.lock)
  const result: SyncResult = {
    status: release ? "complete" : "busy",
    requests: 0,
    channels: 0,
    stored: 0,
    deleted: 0,
    skipped: 0,
  }
  if (!release) return result
  try {
    const block = options.ignoreBlock ? undefined : await readBlock(options.paths)
    if (block && isBlockWaiting(block, (options.now ?? Date.now)())) markBlocked(result, block)
    else await runPass(options, list, result)
    return result
  } finally {
    release()
  }
}

/** A run that asks Discord, filling `result`; the caller holds the label's lock. */
async function runPass(options: SyncOptions, list: SyncList, result: SyncResult): Promise<void> {
  let mirror: Mirror | undefined
  let refusedAtIdentity = false
  let selected = false
  const now = options.now ?? Date.now
  const requested = options.budget ?? MAX_SYNC_REQUESTS
  const budget = Number.isNaN(requested)
    ? MAX_SYNC_REQUESTS
    : Math.max(0, Math.min(MAX_SYNC_REQUESTS, Math.floor(requested)))
  const client = createDiscordClient({ ...options, budget })
  const partial = (code: string, skipped = 0) => {
    result.status = "partial"
    result.skipped += skipped
    result.reason ??= code
  }
  const add = (counts: IngestCounts) => {
    result.stored += counts.stored
    result.deleted += counts.deleted
    result.skipped += counts.skipped
  }
  const finish = (status: SyncStatus, error: string | null) => {
    if (mirror) storeOutcome(mirror, status, error, now)
    else if (refusedAtIdentity) storeInExistingMirror(options.paths.mirror, status, error, now)
  }
  try {
    const user = await verifySyncIdentity(client, options).catch((error: unknown) => {
      // A mirror of another account is not this run's to stamp, and a cancellation is no refusal.
      refusedAtIdentity = !options.signal?.aborted && error instanceof ToolError && !isIdentityMismatch(error)
      throw error
    })
    mirror = openMirrorForWrite(options.paths.mirror)
    add(
      inTransaction(mirror, () => {
        setMeta(mirror!, {
          [ACCOUNT_ID_META]: user.id,
          [SYNC_STARTED_AT_META]: now(),
          [SYNC_STATUS_META]: "running",
          [SYNC_ERROR_META]: null,
        })
        return ingestUsers(mirror!, { me: user.id, now: now() }, [user])
      }),
    )
    const ctx: SyncContext = { mirror, client, me: user.id, now, signal: options.signal, add }
    const channels = await selectChannels(ctx, list, partial)
    selected = true
    const meta = getMeta(mirror)
    const offset = Math.max(0, Number(meta[SYNC_OFFSET_META]) || 0) % (channels.length || 1)
    const rotated = [...channels.slice(offset), ...channels.slice(0, offset)]
    let rechecks = 0
    for (const channel of rotated) {
      checkAbort(options.signal)
      const index = channels.findIndex((entry) => entry.id === channel.id)
      const requestsBefore = client.requests
      // Real attempts rotate even on failure; an unattempted budget stop is restored below.
      inTransaction(mirror, () =>
        setMeta(mirror!, {
          [SYNC_OFFSET_META]: (index + 1) % channels.length,
        }),
      )
      result.channels += 1
      const recheck =
        rechecks < MAX_RECHECK_CHANNELS && isChannelUnchanged(mirror, channel) && needsRecheck(ctx, channel)
      if (recheck) rechecks += 1
      try {
        if (!(await syncChannel(ctx, channel, recheck))) partial("incomplete_history")
      } catch (error) {
        if (error instanceof BudgetSpent && client.requests === requestsBefore) {
          inTransaction(mirror, () => setMeta(mirror!, { [SYNC_OFFSET_META]: index }))
        }
        if (options.signal?.aborted) throw error
        if (error instanceof ToolError && PARTIAL_ERROR_CODES.includes(error.code)) {
          partial(error.code, 1)
          continue
        }
        throw error
      }
    }
    checkAbort(options.signal)
    finish(result.status === "complete" ? "complete" : "partial", result.reason ?? null)
  } catch (error) {
    if (options.signal?.aborted) {
      finish("cancelled", "cancelled")
      throw error
    }
    if (error instanceof BudgetSpent) {
      partial("budget_spent")
      finish("partial", result.reason ?? null)
    } else if (error instanceof ToolError && error.code === "blocked") {
      markBlocked(result, await recordBlock(options.paths, now()))
      finish("partial", "blocked")
    } else if (error instanceof ToolError && PARTIAL_ERROR_CODES.includes(error.code)) {
      partial(error.code)
      finish("partial", result.reason ?? null)
    } else {
      finish(
        error instanceof ToolError && error.code === "unauthenticated" ? "rejected" : "failed",
        error instanceof ToolError ? error.code : "internal_error",
      )
      throw error
    }
  } finally {
    result.requests = client.requests
    mirror?.close()
  }
  // A block can hit only some requests, so passing the identity check alone does not end one.
  if (selected && result.status !== "blocked") await clearBlock(options.paths)
}
