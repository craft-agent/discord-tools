# Local account commands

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
an already-busy label exits 0. A partial run exits 1, says why, and needs
another run. A blocked run exits 1 too: Discord is blocking the account's
requests, and it says since when and when a sync next asks Discord. Until
then each run sends nothing and the schedule stays as it is; `sync --now`
asks at once. Authentication rejection pauses the label's schedule and keeps
its service definition. To resume, run `login` with a new token, then
`service install` for that label.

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
