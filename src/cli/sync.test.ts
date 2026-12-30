import { describe, expect, test } from "bun:test"
import { readdir } from "node:fs/promises"
import { join } from "node:path"
import { ToolError } from "../core"
import { labelPaths } from "../core/discord/labels"
import type { SyncResult } from "../core/discord/sync"
import { EXIT_FAILED, EXIT_OK, EXIT_USAGE } from "./command-io"
import { fakeHost, runCommand, signedInAccount, tempStateDir } from "./commands.testing"
import { runSyncCommand } from "./sync"
import { PROFILE } from "./testing"

const run = runCommand.bind(null, runSyncCommand)
const counts = { requests: 3, channels: 2, stored: 7, deleted: 1, skipped: 0 }

describe("sync command", () => {
  test.each(["complete", "partial", "busy"] as const)("reports %s with its exit code", async (status) => {
    const dir = await tempStateDir()
    await signedInAccount(dir, "work")
    const host = fakeHost(dir)
    const signal = new AbortController().signal
    const env = new Proxy(
      {},
      {
        get: (_target, key) => {
          if (String(key).includes("TOKEN")) throw new Error("entry must not read tokens")
          return undefined
        },
      },
    )
    const result = await run(["--state-dir", dir], {
      env,
      signal,
      serviceHost: host,
      profile: PROFILE,
      syncRun: async (options) => {
        const { env: suppliedEnv, ...rest } = options
        expect(suppliedEnv).toBe(env)
        expect(rest).toEqual({
          stateDir: dir,
          paths: labelPaths(dir, "work"),
          tokenVariable: "DEMO_TOKEN_WORK",
          signal,
        })
        return { status, ...counts }
      },
    })
    expect(result.code).toBe(status === "partial" ? EXIT_FAILED : EXIT_OK)
    expect(result.stdout).toContain(`Sync ${status}: requests=3, channels=2, stored=7, deleted=1, skipped=0.`)
    expect(result.stderr).toBe("")
    expect(host.calls).toEqual([])
  })

  async function report(result: Partial<SyncResult> & Pick<SyncResult, "status">, args: string[] = []) {
    const dir = await tempStateDir()
    await signedInAccount(dir, "work")
    const host = fakeHost(dir)
    let ignoreBlock: boolean | undefined
    let given = false
    const output = await run([...args, "--state-dir", dir], {
      serviceHost: host,
      profile: PROFILE,
      syncRun: async (options) => {
        given = "ignoreBlock" in options
        ignoreBlock = options.ignoreBlock
        return { ...counts, ...result }
      },
    })
    expect(host.calls).toEqual([])
    expect(output.stderr).toBe("")
    return { ...output, given, ignoreBlock }
  }
  const line = (status: string) => `Sync ${status}: requests=3, channels=2, stored=7, deleted=1, skipped=0.\n`

  test.each([
    ["budget_spent", "the run's request limit was reached (budget_spent)"],
    ["incomplete_history", "some history is still to be read (incomplete_history)"],
    ["unknown_server", "the sync list names a server the account is not in (unknown_server)"],
    ["unknown_channel", "the sync list names a channel its server does not list (unknown_channel)"],
    ["forbidden", "Discord refused access (forbidden)"],
    ["not_found", "Discord did not find something it was asked for (not_found)"],
    ["rate_limited", "Discord limited the rate of requests (rate_limited)"],
    ["upstream_error", "Discord failed or could not be reached (upstream_error)"],
    ["unlisted_code", "unlisted_code"],
  ])("a partial run says why: %s", async (reason, words) => {
    const output = await report({ status: "partial", reason })
    expect(output.code).toBe(EXIT_FAILED)
    expect(output.stdout).toBe(`${line("partial")}Reason: ${words}.\nRun sync again to continue.\n`)
  })

  test("a blocked run says when the next one asks, and keeps the schedule", async () => {
    const block = { since: Date.UTC(2026, 0, 2, 3, 4, 5), retryAt: Date.UTC(2026, 0, 2, 6) }
    const output = await report({ status: "blocked", reason: "blocked", block })
    expect(output.code).toBe(EXIT_FAILED)
    expect(output.stdout).toBe(
      `${line("blocked")}Discord is blocking this account's requests (since 2026-01-02T03:04:05.000Z). The next sync that asks Discord is due at 2026-01-02T06:00:00.000Z; until then sync sends nothing. To ask sooner, run sync with --now.\n`,
    )
  })

  test("--now asks despite a block; without it nothing about blocks is passed", async () => {
    expect(await report({ status: "complete" }, ["--now"])).toMatchObject({
      code: EXIT_OK,
      given: true,
      ignoreBlock: true,
    })
    expect(await report({ status: "complete" })).toMatchObject({ code: EXIT_OK, given: false })
  })

  test("unknown labels fail before sync, state creation or service management", async () => {
    const dir = await tempStateDir()
    const host = fakeHost(dir)
    const result = await run(["--account=work", `--state-dir=${join(dir, "absent")}`], {
      serviceHost: host,
      syncRun: async () => {
        throw new Error("must not run")
      },
    })
    expect(result.code).toBe(EXIT_FAILED)
    expect(result.stderr).toContain('account "work" was not found')
    expect(host.calls).toEqual([])
    expect(await readdir(dir)).toEqual([])
  })

  test.each([false, true])(
    "authentication rejection is printed before suspending; suspension failure=%s",
    async (fails) => {
      const dir = await tempStateDir()
      await signedInAccount(dir, "work")
      const events: string[] = []
      let stderr = ""
      const host = fakeHost(dir, {
        run: async (argv) => {
          events.push(argv[1]!)
          return { code: fails ? 1 : 0, stdout: "", stderr: fails ? "private-manager-detail" : "" }
        },
      })
      const result = await run(["--account", "work", "--state-dir", dir], {
        profile: PROFILE,
        serviceHost: host,
        stderr: (text) => {
          stderr += text
          events.push("stderr")
        },
        syncRun: async () => {
          throw new ToolError("unauthenticated", "The token was rejected; sign in again.")
        },
      })
      expect(result.code).toBe(EXIT_FAILED)
      expect(stderr).toContain("The token was rejected; sign in again.")
      expect(stderr.match(/The token was rejected/g)).toHaveLength(1)
      expect(stderr).not.toContain("private-manager-detail")
      expect(events).toEqual(fails ? ["stderr", "disable", "stderr"] : ["stderr", "disable", "bootout"])
      expect(host.calls[0]!.at(-1)).toContain(PROFILE.serviceId)
      expect(result.stdout).toBe("")
      if (fails) expect(stderr).toContain("schedule could not be paused")
    },
  )

  test("a forbidden challenge does not suspend the schedule", async () => {
    const dir = await tempStateDir()
    await signedInAccount(dir, "work")
    const host = fakeHost(dir)
    const result = await run(["--state-dir", dir], {
      serviceHost: host,
      syncRun: async () => {
        throw new ToolError("forbidden", "Complete the account challenge.")
      },
    })
    expect(result.code).toBe(EXIT_FAILED)
    expect(result.stderr).toContain("Complete the account challenge.")
    expect(host.calls).toEqual([])
  })

  test("other failures do not stop the schedule or reveal unexpected error details", async () => {
    const dir = await tempStateDir()
    await signedInAccount(dir, "work")
    const host = fakeHost(dir)
    const result = await run(["--state-dir", dir], {
      serviceHost: host,
      syncRun: async () => {
        throw new Error("private-token-or-message")
      },
    })
    expect(result.code).toBe(EXIT_FAILED)
    expect(result.stderr).toContain("Unexpected error")
    expect(result.stderr).not.toContain("private-token-or-message")
    expect(host.calls).toEqual([])
  })

  test("ambiguous labels produce usage without running", async () => {
    const dir = await tempStateDir()
    await signedInAccount(dir, "first")
    await signedInAccount(dir, "second")
    const result = await run(["--state-dir", dir])
    expect(result.code).toBe(EXIT_USAGE)
    expect(result.stderr).toContain("first, second")
  })

  test.each(
    [
      ["--account"],
      ["--account="],
      ["--account", "Bad"],
      ["--yes"],
      ["--now=x"],
      ["--bogus"],
      ["--state-dir"],
      ["--state-dir="],
      ["--state-dir", "relative"],
      ["--state-dir", "--account", "work", "/state"],
      ["unexpected"],
    ].map((args): [string[]] => [args]),
  )("%j is rejected before running", async (args) => {
    const result = await run(args)
    expect(result.code).toBe(EXIT_USAGE)
    expect(result.stdout).toBe("")
  })
})
