import { isToolError } from "../core"
import { checkLabel, pickLabel, type LabelPaths } from "../core/discord/labels"
import { suspendService } from "../core/discord/service"
import { runSync, type SyncResult } from "../core/discord/sync"
import { tokenVariable } from "../core/discord/token"
import { PROJECT_PROFILE } from "../entry/profile"
import { ACCOUNT_FLAG, handleCommandError, parseCommandStateDir, parseFlagArgs, STATE_DIR_FLAG } from "./command-args"
import { EXIT_FAILED, EXIT_OK, type CommandIo } from "./command-io"

/** Asks Discord now, however recently it blocked the account. */
const NOW_SWITCH = "--now"

/** What each code that made a run partial means to the person; a code not listed is said as it is. */
const PARTIAL_REASONS: Record<string, string> = {
  budget_spent: "the run's request limit was reached",
  incomplete_history: "some history is still to be read",
  unknown_server: "the sync list names a server the account is not in",
  unknown_channel: "the sync list names a channel its server does not list",
  forbidden: "Discord refused access",
  not_found: "Discord did not find something it was asked for",
  rate_limited: "Discord limited the rate of requests",
  upstream_error: "Discord failed or could not be reached",
}

function reasonLine(code: string): string {
  const words = PARTIAL_REASONS[code]
  return `Reason: ${words ? `${words} (${code})` : code}.\n`
}

function blockLine({ since, retryAt }: NonNullable<SyncResult["block"]>): string {
  return `Discord is blocking this account's requests (since ${new Date(since).toISOString()}). The next sync that asks Discord is due at ${new Date(retryAt).toISOString()}; until then sync sends nothing. To ask sooner, run sync with ${NOW_SWITCH}.\n`
}

/**
 * Runs one bounded sync, reporting counts and why it stopped short. Busy is
 * benign; partial work needs another run, and a blocked one waits. Only an
 * authentication failure stops the label's schedule.
 */
export async function runSyncCommand(argv: string[], io: CommandIo): Promise<number> {
  let stateDir: string
  let account: string | undefined
  let ignoreBlock: boolean
  try {
    const { values, switches, rest } = parseFlagArgs(argv, {
      values: [ACCOUNT_FLAG, STATE_DIR_FLAG],
      switches: [NOW_SWITCH],
    })
    ignoreBlock = switches.has(NOW_SWITCH)
    stateDir = parseCommandStateDir(rest, io, values[STATE_DIR_FLAG])
    account = values[ACCOUNT_FLAG]
    if (account !== undefined) checkLabel(account)
  } catch (error) {
    return handleCommandError(error, io, { mode: "usage" })
  }
  let paths: LabelPaths
  try {
    paths = await pickLabel(stateDir, account)
  } catch (error) {
    return handleCommandError(error, io, { mode: "auto" })
  }
  try {
    const result = await (io.syncRun ?? runSync)({
      stateDir,
      paths,
      tokenVariable: tokenVariable((io.profile ?? PROJECT_PROFILE).envPrefix, paths.label),
      env: io.env,
      signal: io.signal,
      ...(ignoreBlock ? { ignoreBlock } : {}),
    })
    io.stdout(
      `Sync ${result.status}: requests=${result.requests}, channels=${result.channels}, stored=${result.stored}, deleted=${result.deleted}, skipped=${result.skipped}.\n`,
    )
    if (result.status === "partial") {
      if (result.reason) io.stdout(reasonLine(result.reason))
      io.stdout("Run sync again to continue.\n")
    }
    if (result.block) io.stdout(blockLine(result.block))
    return result.status === "partial" || result.status === "blocked" ? EXIT_FAILED : EXIT_OK
  } catch (error) {
    if (isToolError(error) && error.code === "unauthenticated") {
      const exitCode = handleCommandError(error, io)
      try {
        await suspendService((io.profile ?? PROJECT_PROFILE).serviceId, paths.label, io.serviceHost)
      } catch {
        io.stderr("The sync schedule could not be paused; uninstall it before retrying.\n")
      }
      return exitCode
    }
    return handleCommandError(error, io, { abortMessage: "Sync was cancelled." })
  }
}
