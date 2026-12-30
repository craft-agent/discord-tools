import { expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { fakeToken } from "../discord/fake-token.testing"
import { writePrivateFile } from "../discord/private-file"
import { writeServiceRecord } from "../discord/service-record"
import { failed, withHome } from "../discord/service.testing"
import { BLOCK_WAIT_MS, recordBlock } from "../discord/sync-block"
import { LAST_SYNC_AT_META, SYNC_STATUS_META } from "../discord/sync-status"
import { recordRejected } from "../discord/token"
import { SYNC_FRESHNESS_MS } from "./health"
import { fixture, NOW, snapshot } from "./read.testing"

const SINCE = NOW - 5000
const SEEN = NOW - 1000
const STALE_SYNC_AT = NOW - SYNC_FRESHNESS_MS - 1
const WAITING_HINT = `Discord is blocking this account's requests. Wait until ${new Date(SEEN + BLOCK_WAIT_MS).toISOString()}; no scheduled sync asks Discord before then.`
const OVER_HINT =
  "Discord was blocking this account's requests when a sync last asked. Wait; the next scheduled sync asks again."

async function blocked(root: string) {
  const h = await fixture(root)
  await recordBlock(h.paths, SINCE)
  await recordBlock(h.paths, SEEN)
  return { ...h, row: async () => (await h.read()).accounts[0]! }
}

test("a blocked account with a stale sync is told to wait, not to sync again", async () => {
  await withHome(async (root) => {
    const h = await blocked(root)
    for (const status of ["complete", "partial"]) {
      h.meta({ [LAST_SYNC_AT_META]: STALE_SYNC_AT, [SYNC_STATUS_META]: status })
      const row = await h.row()
      expect(row).toMatchObject({
        action: "wait",
        health: "attention",
        blocked_since: new Date(SINCE).toISOString(),
        hint: WAITING_HINT,
        recovery_command: null,
      })
      expect(row.reasons).toContain("sync_stale")
      expect(row.reasons).toContain("sync_blocked")
    }
  })
})

test("a fresh last sync does not hide a block, and the read changes nothing", async () => {
  await withHome(async (root) => {
    const h = await blocked(root)
    const before = await snapshot(h.ctx.stateDir!)
    expect(await h.row()).toMatchObject({ action: "wait", health: "attention", reasons: ["sync_blocked"] })
    expect(await snapshot(h.ctx.stateDir!)).toEqual(before)
  })
})

test("after the wait the schedule gets three intervals before the ordinary advice returns", async () => {
  await withHome(async (root) => {
    const h = await fixture(root)
    h.meta({ [LAST_SYNC_AT_META]: STALE_SYNC_AT })
    const row = async () => (await h.read()).accounts[0]!
    await recordBlock(h.paths, NOW - BLOCK_WAIT_MS)
    expect(await row()).toMatchObject({ action: "wait", hint: OVER_HINT, recovery_command: null })
    await recordBlock(h.paths, NOW - BLOCK_WAIT_MS - SYNC_FRESHNESS_MS + 1)
    expect(await row()).toMatchObject({ action: "wait", hint: OVER_HINT })
    await recordBlock(h.paths, NOW - BLOCK_WAIT_MS - SYNC_FRESHNESS_MS)
    const after = await row()
    expect(after.action).toBe("sync")
    expect(after.reasons).toContain("sync_blocked")
  })
})

test("a missing mirror waits out a block", async () => {
  await withHome(async (root) => {
    const h = await blocked(root)
    await rm(h.paths.mirror)
    expect(await h.row()).toMatchObject({
      action: "wait",
      reasons: ["mirror_missing", "sync_never_completed", "sync_blocked"],
    })
  })
})

test("an unscheduled label waits only until the retry time", async () => {
  await withHome(async (root) => {
    const h = await blocked(root)
    h.ctx.runtime!.serviceHost.run = async () => failed(113, "Could not find service")
    expect(await h.row()).toMatchObject({ scheduled: false, action: "wait", hint: WAITING_HINT })
    await recordBlock(h.paths, NOW - BLOCK_WAIT_MS)
    expect(await h.row()).toMatchObject({ scheduled: false, action: "install_service" })
  })
})

test("an unknown scheduler is promised no next sync once the wait is over", async () => {
  await withHome(async (root) => {
    const h = await blocked(root)
    h.ctx.runtime!.serviceHost.run = async () => {
      throw new Error("no scheduler")
    }
    expect(await h.row()).toMatchObject({ scheduled: null, action: "wait", hint: WAITING_HINT })
    await recordBlock(h.paths, NOW - BLOCK_WAIT_MS)
    expect(await h.row()).toMatchObject({ scheduled: null, action: "check_service" })
  })
})

test("a rejected token, a gone service program and an unavailable mirror outrank a block", async () => {
  await withHome(async (root) => {
    const h = await blocked(root)
    await writePrivateFile(h.paths.mirror, "not a database")
    expect(await h.row()).toMatchObject({ action: "check_service", reasons: expect.arrayContaining(["sync_blocked"]) })
    await writeServiceRecord(h.paths, { program: `${root}/gone`, script: `${root}/gone.js` })
    expect(await h.row()).toMatchObject({ action: "install_service" })
    await recordRejected(h.paths, fakeToken(), NOW - 1000)
    expect(await h.row()).toMatchObject({ action: "login" })
  })
})

test("a malformed or future block record is ignored", async () => {
  await withHome(async (root) => {
    const h = await fixture(root)
    const records = [
      "not json",
      JSON.stringify({ since: SEEN, seen: SINCE }),
      JSON.stringify({ since: SINCE, seen: NOW + 1 }),
      JSON.stringify({ since: NOW + 1, seen: NOW + 2 }),
    ]
    for (const record of records) {
      await writePrivateFile(h.paths.block, record)
      expect((await h.read()).accounts[0]).toMatchObject({ blocked_since: null, health: "healthy", reasons: [] })
    }
  })
})
