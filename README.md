# discord-tools

Discord tools for coding agents: chats, messages, search, inbox, people and servers, history, files, sends, threads and roles.

> [!WARNING]
> These tools act from your own Discord account, through the web client's
> API and with your account's token. Discord's terms forbid automating a user
> account ("self-bots"), and an account can be terminated for it, read-only
> use included. Use them only on an account whose loss you accept, and only
> for what you would do yourself, at your own pace. The token is your account:
> whoever holds it reads and writes as you, past your password and your second
> factor.

It runs in OpenCode, Claude Code, Codex, Grok Build, Antigravity, Hermes Agent
and any other MCP host. The tools need [Node.js](https://nodejs.org/) 24 or
later. Plugin installs pinned by a release tag run on macOS (arm64, x64) and
Linux (x64, arm64, glibc); npm installs run wherever wreq-js has a binding.

## Install

Install from a release, never from the default branch: only a release tag
carries the built `dist/`. In the commands below, `<version>` is a release's
version (`1.2.3`).

OpenCode takes the package in `opencode.json`:

```json
{
  "plugins": [{ "package": "@craftsamo/discord-tools@<version>" }],
  "permissions": [{ "action": "discord_*", "resource": "*", "effect": "ask" }]
}
```

The other harnesses install it as a plugin:

```sh
# Claude Code
claude plugin marketplace add craft-agent/plugins
claude plugin install discord-tools@craft-agent

# Codex
codex plugin marketplace add craft-agent/plugins
codex plugin add discord-tools@craft-agent

# Grok Build
grok plugin install craft-agent/discord-tools@v<version> --trust

# Antigravity
agy plugin install https://github.com/craft-agent/discord-tools/tree/v<version>

# Hermes Agent installs a commit: <sha> is the one the release tag names
gh api repos/craft-agent/discord-tools/commits/v<version> --jq .sha
hermes plugins install craft-agent/discord-tools --ref <sha>
hermes plugins enable discord-tools
```

[`docs/install.md`](docs/install.md) covers OpenCode V1, pinning Claude Code
and Codex to a release, any other MCP host, and what each harness needs to
know after installing.

## Tools and skills

Each toolset comes with a skill that tells an agent how to use its tools;
[`docs/settings.md`](docs/settings.md#skills-and-toolsets) says which skills
each harness registers.

`actions` is off by default, because it changes what others already read; turn
it on with `toolsets` (for example `--toolsets all`, or the defaults plus
`actions`). `read_only` leaves it out. Every call names a chat and a message by
id, and the message must be in the mirror. Every action is asked about.

- `discord_message_edit` replaces the text of the account's own message, sent
  exactly as given; `discord_message_delete` removes the account's own
  message, which cannot be undone, and counts a message Discord no longer has
  as deleted (`already`).
- `discord_reaction_add` and `discord_reaction_remove` add or take back the
  account's own reaction on any message: one Unicode emoji, or a custom emoji
  already on the message; never a super reaction.
- `discord_pin_add` and `discord_pin_remove` pin or unpin any message; Discord
  decides whether the account may, and caps a chat at 250 pins.

Before a request, the tool refuses what it can know is wrong: a name for an
id, a message the mirror does not hold, someone else's message to edit or
delete, an unusable emoji, an edit that changes nothing, a system message to
pin, a reaction to take back that is not the account's. Each action is sent
once and never retried, and followed in the mirror. Anything that may have
reached Discord is `uncertain`: `details.applied` says whether one read-back of
the chat saw the new state (`null` when it could not tell). Repeating an
action is harmless, but check the chat and ask first.

`threads` is off by default because it creates lasting posts; turn it on with
`toolsets` (for example `--toolsets all`, or the defaults plus `threads`).
`read_only` leaves all five tools out, and every call is asked about. Targets
are ids the mirror knows: `discord_thread_create` starts a public or private
thread in a text or announcement channel, optionally from a message (public
only); `discord_post_create` creates a text post in a forum or media channel;
`discord_file_post` creates one with files, optionally with text;
`discord_thread_join` and `discord_thread_leave` change only the user's
membership. Tags are ids from `discord_chat_read` method `threads`; files
follow a file send's directory, size and safety rules. Nothing is retried.
Creation has no nonce: for `uncertain`, read `details.read_back`, check the
channel's threads or posts and ask before trying again. Never repeat a
creation blindly; a repeated join is harmless, but check before leaving again.

`roles` is off by default because it changes what others may do; turn it on
with `toolsets` (for example `--toolsets all`, or the defaults plus `roles`).
`read_only` keeps only `discord_role_read`; every write is asked about each
time, even under an allow rule. Read the roles first with method `list` or
`role`: writes need a snapshot no older than 15 minutes, and a change to the
user's own roles needs a fresh read. Targets are server, role and user ids the
mirror knows, never names. Roles can be given, taken, created, edited or
deleted; `administrator` is never given, created or granted, nor is anything
the user lacks. The audit log names the user and records optional `reason`.
Nothing is retried: for `uncertain`, read `details.read_back`, read the roles
again and ask the person. Creation's candidates are only candidates; never
repeat a creation blindly. Giving again or taking again is harmless, but
check first.

`history` is off by default because the export writes files; turn it on with
`toolsets` (for example `--toolsets all`, or the defaults plus `history`).
`read_only` keeps only `discord_history_read`, whose method `counts` counts
the mirror's ordinary messages and replies per chat, author or day, over the
past 30 days by default, without reading text. Totals cover the whole window;
`limit` cuts only rows. Days use `time_zone`, by default the machine's.
`coverage.partial` and `coverage.not_current` flag lower bounds, not Discord's
totals: backfill older gaps in a followed chat or wait for the next sync.

`discord_export_create` writes one chat's history held in one piece by the
mirror, current or not, as Markdown, JSON or JSONL, with whole texts and message
permalinks. Files go under `<download_dir>/exports/`, private (0600 files in a
0700 folder), never overwritten; taken names get a number. `count`, `current`,
`left_out`, `truncated` and `complete_to_start` say what the file covers.
Continue into a new file with `continue.older.before` or `continue.newer.after`;
`continue.backfill_first` means backfill a followed chat before going older.
Every export is asked about. Neither tool makes a request to Discord. Exports
may hold private DMs; never send, upload or share one unless the person asks.

`files` is off by default, because it writes files to disk; turn it on with
`toolsets` (for example `--toolsets all`, or the defaults plus `files`).
`read_only` leaves it out. `discord_file_save` takes a chat and a message by
id, the message being one the mirror holds, and saves its attachments, the
images of its link previews and its stickers to
`<download_dir>/<channel>-<message>/`. Every save is asked about.

Nothing is overwritten: the same name with the same bytes is reported
`already`, any other gets `name-2.ext`. Files come only from Discord's own
CDN and media proxy, without the token, never from the site behind a link. Each file is
checked by its name, its declared type and its bytes before it is kept:
programs, installers, scripts and archives that cannot be read are `refused`,
and a file over `download_max_mb` is `too_large`. The others go on, each with
its outcome. Files carry no execute bit and, on macOS, are marked as
downloaded.

An archive (`.zip`, `.tar`, `.tar.gz`, `.tgz`) is saved packed, with a listing
of what it holds. With `unpack: true`, and only when asked, it is also
unpacked into a new folder beside it, all of it or only the `entries` named
from the listing. Where files go and their size limit are the `download_dir`
and `download_max_mb` [settings](docs/settings.md).

### Grants (`grants`)

Off by default. Delegates bounded writes for jobs where no person can answer;
see [Writes no one is there to approve](docs/permissions.md#writes-no-one-is-there-to-approve).

| Tool                   | What it does                                             | Class          |
| ---------------------- | -------------------------------------------------------- | -------------- |
| `discord_grant_create` | ask a person to delegate one tool's writes within limits | administrative |
| `discord_grant_read`   | list grants and their use, or read the usage log         | read           |
| `discord_grant_revoke` | remove a grant so no more calls run under it             | overwrite      |

## Local account commands

These are commands for a person, not agent tools. They print plain text;
`list`, `run` and `target` keep their JSON output.

```sh
discord-tools-cli login --account default
discord-tools-cli sync --account default
discord-tools-cli service install --account default
discord-tools-cli service status --account default
discord-tools-cli service uninstall --account default
discord-tools-cli remove --account default
```

`login` verifies the account with Discord. When
`DISCORD_TOOLS_TOKEN_DEFAULT` is supplied in its environment, it uses that
variable and stores no token. Otherwise, it reads a token from standard input:
one hidden line at a terminal, or a UTF-8 pipe through EOF. A secret manager
can pipe its output directly into `discord-tools-cli login --account default`.
The verified token is then stored in the label's private token file (mode 600).
Never pass a token as a command-line argument.

Each accepts `--state-dir <directory>`; otherwise `DISCORD_TOOLS_STATE_DIR`
or the default state directory is used. Status distinguishes a scheduled
job from a run currently in progress. Status and uninstall accept an explicit
label even after its local state has been removed.

`sync` runs one bounded pass and prints status and counts. A complete run or
an already-busy label exits 0; a partial run exits 1 and needs another run.
Authentication rejection pauses the label's schedule and keeps its service
definition. To resume, run `login` with a new token, then `service install`
for that label.

`service install` requires a signed-in label and schedules the installed CLI
every five minutes: a launchd agent on macOS, or a systemd user timer and
oneshot service on Linux. Keep that CLI installation and its Node runtime
available at their installed paths, and run `service install` again after
updating either. The service definition records the
runtime, command, state directory and `PATH`, never a token. Where Node's path
holds its version, as under a version manager, `service install` records a
`node` on `PATH` at a path without it that starts the same Node, and warns when
there is none; that `node` then runs whichever Node the manager makes current.
The label's `service.json` keeps the runtime and CLI paths; `service status`
and `discord_account_read` say when either is gone, once the service has been
installed with this version. A service manager
does not automatically inherit the terminal's environment: when using
`DISCORD_TOOLS_TOKEN_<LABEL>`, supply it independently to the scheduled
service's environment, as well as to the harness that starts the MCP server.

On macOS, Login Items lists the service as `discord-tools-sync-<label>`: the
agent starts through that launcher script, which `service install` writes to
`~/Library/Application Support/io.github.craft-agent.discord-tools/` and
`service uninstall` deletes. Switching the item off there stops syncing.

`remove` asks you to type the label. For a non-interactive command, pass
`--yes`. It uninstalls the scheduled job, refuses while the label is busy,
and deletes that label's local state, including its mirror and token file.
If a foreground sync is still running, the state is kept and the schedule
stays stopped; stop that run before trying removal again.
It neither deletes anything on Discord nor removes credentials supplied by
the environment. Other labels are kept.

## Documentation

| Document                           | What it covers                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| [Install](docs/install.md)         | every harness's install steps and what to know after installing               |
| [Settings](docs/settings.md)       | the settings, their flags and variables, and where each harness reads them    |
| [Permissions](docs/permissions.md) | which calls each harness asks about, and grants for writes no one can approve |
| [Development](docs/development.md) | adding a tool, declaring its options, and the repository's layout             |
| [Conventions](docs/conventions.md) | how the tools are named and how they behave                                   |
| [Releasing](RELEASING.md)          | how a release is made                                                         |
| [Contributing](CONTRIBUTING.md)    | how to propose a change and get it merged                                     |

## License

[AGPL-3.0 with Commons Clause](LICENSE)
