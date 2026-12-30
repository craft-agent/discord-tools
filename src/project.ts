import type { OptionSpec } from "./core"

/** What makes this package itself; a project made from the starter sets these once (the setup script does). */
export const PROJECT = {
  /** The plugin, MCP server and program name. */
  name: "discord-tools",
  /** The command line the Hermes plugin calls. */
  cli: "discord-tools-cli",
  /** The identity under which each account's scheduled sync is registered. */
  serviceId: "io.github.craft-agent.discord-tools",
  /** Every tool ID starts with `<toolPrefix>_`. */
  toolPrefix: "discord",
  /** Every setting's environment variable is `<envPrefix>_<SETTING>`. */
  envPrefix: "DISCORD_TOOLS",
  /** The toolsets, in the order `all` lists them. */
  toolsets: [
    "account",
    "sync",
    "chats",
    "search",
    "inbox",
    "people",
    "sends",
    "history",
    "files",
    "actions",
    "threads",
    "roles",
  ] as readonly string[],
  /** The toolsets on when a setting names none. */
  defaultToolsets: ["account", "sync", "chats", "search", "inbox", "people", "sends"] as readonly string[],
  /** The package's own settings, which the tools themselves read: each snake_case name and its type, with bounds when it needs them. */
  options: {
    state_dir: "path",
    download_dir: "path",
    download_max_mb: { type: "number", integer: true, min: 1, max: 500 },
    send_dirs: { type: "paths", max: 20 },
    send_max_mb: { type: "number", integer: true, min: 1, max: 500 },
  } as Readonly<Record<string, OptionSpec>>,
  /** The environment variables the tools read besides the settings, which Codex forwards to the server after them. One that holds a credential is also in the Hermes plugin's `SECRET_VARIABLES`. */
  toolVariables: [] as readonly string[],
} as const
