import { readFile, writeFile } from "node:fs/promises"
import { afterEach, describe, expect, test } from "bun:test"
import type { ToolSpec } from "../core"
import { createActionsFixture, OWN } from "../core/actions/actions.testing"
import { discordMessageDelete } from "../core/actions/delete-tool"
import { discordMessageEdit } from "../core/actions/edit-tool"
import type { ChatFixture } from "../core/chats/read.testing"
import { ALICE, CHANNEL, SERVER } from "../core/discord/objects.testing"
import { createAssignFixture } from "../core/roles/assign.testing"
import { discordRoleAssign } from "../core/roles/assign-tool"
import { discordRoleDelete, discordRoleEdit } from "../core/roles/manage-tool"
import { TIE_A } from "../core/roles/roles.testing"
import { ALL_TOOLS } from "../tools"
import { approvalOf } from "./pin"

const NOT_A_DATABASE = "not a database"

let f: ChatFixture | undefined

afterEach(() => f?.dispose())

describe("a tool whose arguments do not say what is lost", () => {
  const message = { channel: CHANNEL, message: OWN }
  const role = { server: SERVER, role: TIE_A }

  /** One call of each tool that needs its description, with the fixture whose mirror holds what it names. */
  const CALLS: [string, ToolSpec, object, () => Promise<ChatFixture>][] = [
    ["a message's delete", discordMessageDelete, message, createActionsFixture],
    ["a message's edit", discordMessageEdit, { ...message, text: "new" }, createActionsFixture],
    ["a role's delete", discordRoleDelete, role, createAssignFixture],
    ["a role's edit", discordRoleEdit, { ...role, name: "Tea" }, createAssignFixture],
    ["a role's members", discordRoleAssign, { ...role, users: [ALICE] }, createAssignFixture],
  ]

  test("is one of these", () => {
    const needing = ALL_TOOLS.filter((spec) => spec.needsDescription).map(({ id }) => id)
    expect(CALLS.map(([, { id }]) => id).sort()).toEqual(needing.sort())
  })

  test.each(CALLS)("is described and pinned over a healthy mirror: %s", async (_what, spec, args, create) => {
    f = await create()
    const approval = await approvalOf(spec, args, f.ctx)
    expect(approval.refused).toBeUndefined()
    expect(approval.description).toBeDefined()
    expect(approval.pin).toBeDefined()
  })

  test.each(CALLS)("is refused while the mirror cannot be read, and no one is asked: %s", async (...call) => {
    const [, spec, args, create] = call
    f = await create()
    await writeFile(f.paths.mirror, NOT_A_DATABASE)
    const approval = await approvalOf(spec, args, f.ctx)
    expect(approval.refused?.code).toBe("internal_error")
    expect(approval.refused?.cause).toMatchObject({ message: expect.stringContaining("file is not a database") })
    expect(approval.resources).toBeUndefined()
    expect(f.discord.api).toEqual([])
    expect(await readFile(f.paths.mirror, "utf8")).toBe(NOT_A_DATABASE)
  })
})
