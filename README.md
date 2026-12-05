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

Each toolset comes with a skill that tells an agent how to use its tools.

| Toolset   | Covers                                                                        |
| --------- | ----------------------------------------------------------------------------- |
| `account` | local account, token and sync health                                          |
| `sync`    | the sync list: showing it, following and unfollowing servers and channels     |
| `chats`   | servers, channels, DMs and messages                                           |
| `search`  | the mirror, or Discord's own search                                           |
| `inbox`   | mentions, waiting chats, saves and marking a chat read                        |
| `people`  | friends, notes, profiles, members and a server's info                         |
| `sends`   | sending texts and files                                                       |
| `actions` | editing, deleting, reacting to and pinning messages; off by default           |
| `threads` | creating, posting in, joining and leaving threads; off by default             |
| `roles`   | reading, giving, taking, creating, editing and deleting roles; off by default |
| `history` | counting messages and exporting a chat's history; off by default              |
| `files`   | saving a message's files to disk; off by default                              |
| `grants`  | delegating bounded writes for jobs where no person can answer; off by default |

[`docs/tools.md`](docs/tools.md) lists every tool with what it does and its
write class.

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
| [Tools](docs/tools.md)             | every tool, by toolset, with what it does and its write class                 |
| [Settings](docs/settings.md)       | the settings, their flags and variables, and where each harness reads them    |
| [Permissions](docs/permissions.md) | which calls each harness asks about, and grants for writes no one can approve |
| [Development](docs/development.md) | adding a tool, declaring its options, and the repository's layout             |
| [Conventions](docs/conventions.md) | how the tools are named and how they behave                                   |
| [Releasing](RELEASING.md)          | how a release is made                                                         |
| [Contributing](CONTRIBUTING.md)    | how to propose a change and get it merged                                     |

## License

[AGPL-3.0 with Commons Clause](LICENSE)
