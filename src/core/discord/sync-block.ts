import { isRecord } from "./ingest-values"
import type { LabelPaths } from "./labels"
import { readJsonFile, writePrivateFile } from "./private-file"
import { removeFile } from "./service-types"

/** How long a sync run asks Discord for nothing after it last met a block. */
export const BLOCK_WAIT_MS = 60 * 60 * 1000

/** A block a sync run met: when it was first met and when last, both Unix time in milliseconds. */
export type SyncBlock = { since: number; seen: number }

function isTime(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0
}

/**
 * The label's block record, or `undefined` when the file is missing, unreadable, not JSON, or `since` and `seen`
 * are not two times in that order. Never throws for those cases.
 */
export async function readBlock(paths: LabelPaths): Promise<SyncBlock | undefined> {
  const parsed = await readJsonFile(paths.block)
  if (!isRecord(parsed)) return undefined
  const { since, seen } = parsed
  if (!isTime(since) || !isTime(seen) || since > seen) return undefined
  return { since, seen }
}

/**
 * Records a block met at `now`, keeping when an already recorded one began. The record (mode 600) is written
 * atomically, so a reader never sees a partial file.
 */
export async function recordBlock(paths: LabelPaths, now: number): Promise<SyncBlock> {
  const previous = await readBlock(paths)
  const block = { since: previous && previous.since <= now ? previous.since : now, seen: now }
  await writePrivateFile(paths.block, JSON.stringify(block))
  return block
}

/** Deletes the label's block record; a missing file is not an error. */
export async function clearBlock(paths: LabelPaths): Promise<void> {
  await removeFile(paths.block)
}

/** When the wait for a block ends. */
export function blockRetryAt(block: SyncBlock): number {
  return block.seen + BLOCK_WAIT_MS
}

/** Whether the wait still lasts. A record from after `now`, as when the clock moved back, holds nothing back. */
export function isBlockWaiting(block: SyncBlock, now: number): boolean {
  return now >= block.seen && now < blockRetryAt(block)
}
