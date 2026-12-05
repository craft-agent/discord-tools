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

## Documentation

| Document                                   | What it covers                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------- |
| [Install](docs/install.md)                 | every harness's install steps and what to know after installing               |
| [Tools](docs/tools.md)                     | every tool, by toolset, with what it does and its write class                 |
| [Settings](docs/settings.md)               | the settings, their flags and variables, and where each harness reads them    |
| [Permissions](docs/permissions.md)         | which calls each harness asks about, and grants for writes no one can approve |
| [Local account commands](docs/accounts.md) | the commands a person runs to sign in, sync and install the sync service      |
| [Development](docs/development.md)         | adding a tool, declaring its options, and the repository's layout             |
| [Conventions](docs/conventions.md)         | how the tools are named and how they behave                                   |
| [Releasing](RELEASING.md)                  | how a release is made                                                         |
| [Contributing](CONTRIBUTING.md)            | how to propose a change and get it merged                                     |

## License

[AGPL-3.0 with Commons Clause](LICENSE)
