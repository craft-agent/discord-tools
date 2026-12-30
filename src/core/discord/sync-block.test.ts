import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ensureLabelDir, type LabelPaths } from "./labels"
import { BLOCK_WAIT_MS, blockRetryAt, clearBlock, isBlockWaiting, readBlock, recordBlock } from "./sync-block"

let root: string
let paths: LabelPaths

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "sync-block-"))
  paths = await ensureLabelDir(join(root, "state"), "default")
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("the block record", () => {
  test("is written with mode 0600 and no staging file remains", async () => {
    expect(await recordBlock(paths, 1000)).toEqual({ since: 1000, seen: 1000 })
    expect(await readBlock(paths)).toEqual({ since: 1000, seen: 1000 })
    expect(JSON.parse(readFileSync(paths.block, "utf8"))).toEqual({ since: 1000, seen: 1000 })
    expect(statSync(paths.block).mode & 0o777).toBe(0o600)
    expect(readdirSync(paths.dir)).toEqual(["block.json"])
  })

  test("keeps when the block began and moves when it was last met", async () => {
    await recordBlock(paths, 1000)
    expect(await recordBlock(paths, 5000)).toEqual({ since: 1000, seen: 5000 })
    expect(await readBlock(paths)).toEqual({ since: 1000, seen: 5000 })
  })

  test("starts again when the recorded block began after now", async () => {
    await recordBlock(paths, 5000)
    expect(await recordBlock(paths, 1000)).toEqual({ since: 1000, seen: 1000 })
  })

  test.each([
    ["not JSON", "{not json"],
    ["not an object", "7"],
    ["null", "null"],
    ["a missing since", JSON.stringify({ seen: 1 })],
    ["a missing seen", JSON.stringify({ since: 1 })],
    ["a text time", JSON.stringify({ since: "1", seen: 2 })],
    ["a negative time", JSON.stringify({ since: -1, seen: 2 })],
    ["a fractional time", JSON.stringify({ since: 1, seen: 2.5 })],
    ["an unsafe integer", '{"since":1,"seen":9007199254740992}'],
    ["a since after seen", JSON.stringify({ since: 3, seen: 2 })],
  ])("is ignored and replaced when it holds %s", async (_name, body) => {
    writeFileSync(paths.block, body)
    expect(await readBlock(paths)).toBeUndefined()
    expect(await recordBlock(paths, 1000)).toEqual({ since: 1000, seen: 1000 })
  })

  test("is absent when the file is missing or unreadable", async () => {
    expect(await readBlock(paths)).toBeUndefined()
    mkdirSync(paths.block)
    expect(await readBlock(paths)).toBeUndefined()
  })

  test("is cleared, and clearing a missing one is fine", async () => {
    await recordBlock(paths, 1000)
    await clearBlock(paths)
    expect(existsSync(paths.block)).toBe(false)
    await clearBlock(paths)
  })
})

test("the wait lasts from when the block was last met until the retry time", () => {
  const block = { since: 0, seen: 10_000 }
  expect(blockRetryAt(block)).toBe(10_000 + BLOCK_WAIT_MS)
  expect(isBlockWaiting(block, 9999)).toBe(false)
  expect(isBlockWaiting(block, 10_000)).toBe(true)
  expect(isBlockWaiting(block, blockRetryAt(block) - 1)).toBe(true)
  expect(isBlockWaiting(block, blockRetryAt(block))).toBe(false)
})
