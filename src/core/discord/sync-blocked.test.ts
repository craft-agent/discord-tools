import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { getMeta, setMeta } from "./mirror"
import { ACCOUNT_ID_META } from "./mirror-meta"
import { MIRROR_VERSION } from "./mirror-schema"
import { BLOCK_WAIT_MS, readBlock, recordBlock } from "./sync-block"
import { acquireSyncLock } from "./sync-lock"
import { LAST_SYNC_AT_META, SYNC_ERROR_META, SYNC_FINISHED_AT_META, SYNC_STATUS_META } from "./sync-status"
import { createSyncHarness, SYNC_CHANNEL, SYNC_ME, syncMessage, type SyncHarness } from "./sync-testing"

let h: SyncHarness
beforeEach(async () => {
  h = await createSyncHarness()
})
afterEach(async () => {
  const release = acquireSyncLock(h.paths.lock)
  expect(release).toBeDefined()
  release?.()
  await h.dispose()
})

const BLOCKED = { status: 403, json: { code: 40333, message: "internal network error" } }
const NO_COUNTS = { channels: 0, stored: 0, deleted: 0, skipped: 0 }
const history = `/channels/${SYNC_CHANNEL}/messages`

function follow(...servers: { id: string; channels?: string[] }[]) {
  return writeFile(join(h.paths.dir, "sync.json"), JSON.stringify({ servers }))
}

function outcome() {
  const meta = h.inspect(getMeta)
  return {
    status: meta[SYNC_STATUS_META],
    error: meta[SYNC_ERROR_META],
    finishedAt: Number(meta[SYNC_FINISHED_AT_META]),
    lastSyncAt: meta[LAST_SYNC_AT_META],
  }
}

function sent() {
  return h.discord.api.map((request) => request.path)
}

test("a block at the identity check creates no mirror and records when it was met", async () => {
  h.discord.route("GET", "/users/@me", BLOCKED)
  const result = await h.run()
  const at = h.now()
  expect(result).toEqual({
    status: "blocked",
    reason: "blocked",
    requests: 1,
    ...NO_COUNTS,
    block: { since: at, retryAt: at + BLOCK_WAIT_MS },
  })
  expect(await readBlock(h.paths)).toEqual({ since: at, seen: at })
  expect(existsSync(h.paths.mirror)).toBe(false)
})

test("a block at the identity check is recorded in an existing mirror, keeping the last sync", async () => {
  await h.run()
  const { lastSyncAt } = outcome()
  h.advance(1000)
  h.discord.route("GET", "/users/@me", BLOCKED)
  expect((await h.run()).status).toBe("blocked")
  expect(outcome()).toEqual({ status: "partial", error: "blocked", finishedAt: h.now(), lastSyncAt })
})

test("a 401 at the identity check records the rejection in an existing mirror", async () => {
  await h.run()
  const { lastSyncAt } = outcome()
  h.discord.route("GET", "/users/@me", { status: 401, json: { message: "no" } })
  await expect(h.run()).rejects.toMatchObject({ code: "unauthenticated" })
  expect(outcome()).toEqual({ status: "rejected", error: "unauthenticated", finishedAt: h.now(), lastSyncAt })
})

test.each([
  ["another refusal", { status: 403, json: { message: "no access" } }, "forbidden"],
  ["a malformed identity", { status: 200, json: { id: SYNC_ME } }, "upstream_error"],
])("%s at the identity check is recorded as partial in an existing mirror", async (_name, response, code) => {
  await h.run()
  h.discord.route("GET", "/users/@me", response)
  expect(await h.run()).toMatchObject({ status: "partial", reason: code })
  expect(outcome()).toMatchObject({ status: "partial", error: code })
})

test("a spent budget at the identity check is not recorded", async () => {
  await h.run()
  const before = h.inspect(getMeta)
  expect(await h.run({ budget: 0 })).toMatchObject({ status: "partial", reason: "budget_spent" })
  expect(h.inspect(getMeta)).toEqual(before)
})

test("a cancellation at the identity check is not recorded", async () => {
  await h.run()
  const before = h.inspect(getMeta)
  const controller = new AbortController()
  h.discord.route("GET", "/users/@me", () => {
    controller.abort()
    return BLOCKED
  })
  await expect(h.run({ signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" })
  expect(h.inspect(getMeta)).toEqual(before)
  expect(existsSync(h.paths.block)).toBe(false)
})

test("an account mismatch writes nothing to the mirror", async () => {
  h.write((m) => setMeta(m, { [ACCOUNT_ID_META]: "9999", marker: "keep" }))
  await expect(h.run()).rejects.toMatchObject({
    code: "unauthenticated",
    details: { reason: "identity_mismatch" },
  })
  expect(h.inspect(getMeta)).toEqual({ [ACCOUNT_ID_META]: "9999", marker: "keep" })
})

test("an older mirror is left as it is and the block still ends the run", async () => {
  h.write((m) => m.exec(`PRAGMA user_version = ${MIRROR_VERSION - 1}`))
  const before = await readFile(h.paths.mirror)
  h.discord.route("GET", "/users/@me", BLOCKED)
  expect((await h.run()).status).toBe("blocked")
  expect(await readFile(h.paths.mirror)).toEqual(before)
})

test("a block of the server list ends the run at once, keeping what was committed", async () => {
  await follow({ id: "11" })
  h.dm("100")
  h.discord.route("GET", "/users/@me/guilds", BLOCKED)
  const result = await h.run()
  expect(result).toMatchObject({ status: "blocked", reason: "blocked", channels: 0, requests: 3 })
  expect(sent()).toEqual(["/users/@me", "/users/@me/channels", "/users/@me/guilds"])
  expect(outcome()).toMatchObject({ status: "partial", error: "blocked", lastSyncAt: undefined })
  expect(await readBlock(h.paths)).toEqual({ since: h.now(), seen: h.now() })
})

test("a block of one server's channel list asks nothing further, over an earlier partial reason", async () => {
  await follow({ id: "10" }, { id: "11" }, { id: "12" })
  h.dm("100")
  h.discord.route("GET", "/users/@me/guilds", { status: 200, json: [{ id: "11" }, { id: "12" }] })
  h.discord.route("GET", "/guilds/11/channels", BLOCKED)
  expect(await h.run()).toMatchObject({ status: "blocked", reason: "blocked", channels: 0, skipped: 1 })
  expect(sent()).toEqual(["/users/@me", "/users/@me/channels", "/users/@me/guilds", "/guilds/11/channels"])
  expect(outcome()).toMatchObject({ status: "partial", error: "blocked" })
})

test("a block of a channel's messages asks nothing further and keeps the earlier channel", async () => {
  h.discord.route("GET", "/users/@me/channels", {
    status: 200,
    json: ["2001", "2002", "2003"].map((id) => ({ id, type: 1, last_message_id: "100" })),
  })
  h.discord.route("GET", "/channels/2001/messages", { status: 200, json: [syncMessage("100", "2001")] })
  h.discord.route("GET", "/channels/2002/messages", BLOCKED)
  const result = await h.run()
  expect(result).toMatchObject({ status: "blocked", reason: "blocked", channels: 2, skipped: 0 })
  expect(result.stored).toBeGreaterThan(0)
  expect(sent().filter((path) => path.endsWith("/messages"))).toEqual([
    "/channels/2001/messages",
    "/channels/2002/messages",
  ])
  expect(outcome()).toMatchObject({ status: "partial", error: "blocked" })
})

test("within the hour a run sends nothing and leaves everything as it was", async () => {
  h.dm("100")
  h.discord.route("GET", history, BLOCKED)
  const first = await h.run()
  const requests = h.discord.requests.length
  const meta = h.inspect(getMeta)
  const record = await readFile(h.paths.block, "utf8")
  h.advance(BLOCK_WAIT_MS - 1)
  expect(await h.run()).toEqual({
    status: "blocked",
    reason: "blocked",
    requests: 0,
    ...NO_COUNTS,
    block: first.block!,
  })
  expect(h.discord.requests).toHaveLength(requests)
  expect(h.inspect(getMeta)).toEqual(meta)
  expect(await readFile(h.paths.block, "utf8")).toBe(record)
})

test("at the retry time a run asks again, keeping since and moving seen", async () => {
  h.discord.route("GET", "/users/@me", BLOCKED)
  const first = await h.run()
  h.advance(first.block!.retryAt - h.now())
  const second = await h.run()
  expect(second).toMatchObject({ status: "blocked", requests: 1 })
  expect(second.block).toEqual({ since: first.block!.since, retryAt: h.now() + BLOCK_WAIT_MS })
  expect(await readBlock(h.paths)).toEqual({ since: first.block!.since, seen: h.now() })
})

test("ignoreBlock asks at once", async () => {
  h.discord.route("GET", "/users/@me", BLOCKED)
  await h.run()
  h.discord.route("GET", "/users/@me", { status: 200, json: { id: SYNC_ME, username: "tester" } })
  expect(await h.run({ ignoreBlock: true })).toMatchObject({ status: "complete", requests: 2 })
  expect(existsSync(h.paths.block)).toBe(false)
})

test("passing the identity check while the server list stays blocked keeps when the block began", async () => {
  await follow({ id: "11" })
  h.discord.route("GET", "/users/@me/guilds", BLOCKED)
  const first = await h.run()
  h.advance(BLOCK_WAIT_MS)
  const second = await h.run()
  expect(second).toMatchObject({ status: "blocked", requests: 3 })
  expect(second.block!.since).toBe(first.block!.since)
  expect(second.block!.retryAt).toBeGreaterThan(first.block!.retryAt)
})

test.each([
  ["complete", "complete", undefined],
  ["partial for another reason", "partial", "unknown_server"],
  ["out of budget after the channel lists", "partial", "budget_spent"],
])("a later run that is %s removes the record", async (name, status, reason) => {
  if (reason === "unknown_server") {
    await follow({ id: "11" })
    h.discord.route("GET", "/users/@me/guilds", { status: 200, json: [] })
  }
  h.dm("100")
  h.discord.route("GET", history, { status: 200, json: [syncMessage("100", SYNC_CHANNEL)] })
  await recordBlock(h.paths, h.now() - BLOCK_WAIT_MS)
  const result = await h.run(reason === "budget_spent" ? { budget: 2 } : {})
  expect(result.status).toBe(status as typeof result.status)
  expect(result.reason).toBe(reason!)
  expect(result.block).toBeUndefined()
  expect(existsSync(h.paths.block)).toBe(false)
})

test.each([
  ["before the channel lists are read", "/users/@me/channels", { status: 500, json: {} }],
  ["out of budget before the channel lists are read", undefined, undefined],
])("a run that ends %s keeps the record", async (_name, path, response) => {
  if (path) h.discord.route("GET", path, response!)
  const record = await recordBlock(h.paths, h.now() - BLOCK_WAIT_MS)
  expect((await h.run(path ? {} : { budget: 1 })).status).toBe("partial")
  expect(await readBlock(h.paths)).toEqual(record)
})

test("a failed run keeps the record", async () => {
  h.dm("100")
  h.discord.route("GET", history, { status: 401, json: { message: "no" } })
  const record = await recordBlock(h.paths, h.now() - BLOCK_WAIT_MS)
  await expect(h.run()).rejects.toMatchObject({ code: "unauthenticated" })
  expect(await readBlock(h.paths)).toEqual(record)
})

test("a malformed record holds nothing back", async () => {
  await writeFile(h.paths.block, "{not json")
  expect((await h.run()).status).toBe("complete")
})
