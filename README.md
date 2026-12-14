# nerdo-forge — Plugin Marketplace

A Claude Code plugin marketplace with three installable plugins: **nerdo-essentials** (agents, statusline, commands, setup, skills), **nerdo-mcp-bundle** (MCP servers), and **jj-snapshot** (jj working-copy snapshots).

## What's Included

### nerdo-essentials

The primary plugin. Includes:

**Statusline** — A rich status bar showing:
- Directory name with context-aware folder icon
- Language runtime versions (bun/node, python, go, rust) detected from project files
- [Jujutsu (jj)](https://github.com/jj-vcs/jj) VCS info: working copy and parent change IDs, descriptions, file change counts with color-coded status

**Specialized agents** — researcher, root-cause-analyzer, ui-tester — spawned by the host Claude Code session for delegated work.

**Setup command** — configures statusline and permission bundles.

**Skills** — `command-secrets`, how a command gets its keys: store the key in OpenBao, add a profile naming
each variable's full OpenBao path and field, add the `bin/` wrapper, and check it. It fires when a command needs
a token or key from OpenBao, when a CLI is set up, or when a key is added or rotated. A caller that may need
auth runs `<command>+` first; the plain command has no keys.

`socratic-tutor`, a strict tutor that teaches a topic by asking questions, tracks a skill map at levels 0–5, and ends with a final assessment. Start it by asking to be taught, tutored, quizzed, or drilled on a topic. Copied unchanged from [janestreet/agent_skills](https://github.com/janestreet/agent_skills), under the MIT license kept beside it in `skills/socratic-tutor/LICENSE.md`. The commit it was copied from is recorded in `plugins/nerdo-essentials/upstream-skills.json`.

### nerdo-mcp-bundle

Seven MCP servers (you approve each on first load):

| Server | Launched via | Notes |
|---|---|---|
| `context7` | `bunx @upstash/context7-mcp` | |
| `clear-thought` | `bunx @waldzellai/clear-thought-onepointfive` | |
| `json-emitter` | `bunx @nerdo/json-emitter-mcp` | |
| `precision-math` | `bunx @nerdo/precision-math-mcp` | |
| `excel` | `uvx excel-mcp-server stdio` | Requires Python's [`uv`](https://docs.astral.sh/uv/) on `PATH` |
| `playwright-headless` | bundled `scripts/launch-playwright-mcp.ts` | Invisible browser for background runs. See below |
| `playwright-headed` | bundled `scripts/launch-playwright-mcp.ts --headed` | Visible browser window to watch along. See below |

**Requirements:** [`bun`](https://bun.sh) on `PATH` (for the `bunx` servers and the Playwright launcher), and `uv`/`uvx` for `excel`.

**Headed vs headless:** Playwright's browser mode is fixed when the MCP server starts (there is no per-call toggle), so the bundle ships the same launcher twice — `playwright-headless` (default, invisible) and `playwright-headed` (a visible window you can watch). Both register in every session; call the headed server's `browser_*` tools when you want to see the browser, the headless server's otherwise.

**Playwright browser:** both launchers try `PLAYWRIGHT_CHROME_PATH`, then a `PATH` lookup for `chromium` → `chromium-browser` → `google-chrome-stable` → `google-chrome`, validating each with a quick headless launch so a present-but-broken browser is skipped. If none works, they hand off to Playwright's own bundled browser (which the server downloads on first use). On a machine where the bundled browser is broken — e.g. a container missing system libraries, the case this exists for — start Claude with `PLAYWRIGHT_CHROME_PATH=/path/to/chromium claude` to point it at a working browser; that takes precedence over everything else.

> **Already added these at user scope?** If you previously ran `claude mcp add -s user <name> …` for any of the seven, that name now exists twice. Remove the user-scope copy so the bundle's is the single source: `claude mcp remove -s user <name>`. (`prime-directive` is *not* bundled, so leave any user-scope registration of it alone.)

### jj-snapshot

An omp plugin that runs `jj status` after every tool execution, giving you a granular, restorable history in `jj op log`. See `plugins/jj-snapshot/README.md` for details.

## Installation

### From GitHub

```
/plugin marketplace add nerdo/nerdo-plugins
/plugin install nerdo-essentials@nerdo-plugins
```

This installs the primary plugin. The marketplace also lists **nerdo-mcp-bundle** and **jj-snapshot** — install those separately if you want MCP servers or jj snapshots.

### From a local clone

```bash
git clone <repo-url> ~/path/to/nerdo-forge
```

Then in Claude Code:
 
```
/plugin marketplace add ~/path/to/nerdo-forge/plugins/nerdo-essentials
/plugin install nerdo-essentials@nerdo-plugins
```

### Pi

The same skills load in pi: the root `package.json` declares `pi.skills`, so the repository is a pi package.

```
pi install git:git@github.com:nerdo/nerdo-forge@<commit>
```

Pin a commit; a git ref does not move on its own. Agents, slash commands, hooks, the statusline and the MCP servers
are Claude Code's and do not travel this way.

### Setup

After installing nerdo-essentials, run:

```
/nerdo-essentials:setup
```

This will:
1. Configure your Claude config directory's `settings.json` (honoring `CLAUDE_CONFIG_DIR`, defaulting to `~/.claude`) to use the statusline
2. Reconcile permission bundles and optionally disable auto-memory
3. Confirm everything is wired up

Restart Claude Code for changes to take effect.

## Development

Requires [bun](https://bun.sh).

```bash
bun install
bun run test        # Run the tests
bun run typecheck   # Type-check without emitting
bun run skills:sync # Copy the latest upstream skills into nerdo-essentials
```

### Updating upstream skills

`plugins/nerdo-essentials/upstream-skills.json` lists the repositories whose skills the plugin copies. For each one, `bun run skills:sync`:

- Copies every top-level folder that holds a `SKILL.md` into `plugins/nerdo-essentials/skills/`, replacing the old copy whole.
- Puts the repository's license file beside each copied skill.
- Removes a copied skill that the repository no longer has.
- Records the commit it copied and the skills it took.
- Stops with an error, before changing anything for that repository, when an upstream skill has the same name as a local skill that did not come from it.

It prints what it added, updated, and removed. Review the change with `jj diff`, then release it as a minor version (`bun run bump:minor`). To take skills from another repository, add an entry to `sources` with `repo`, `ref` (the branch), `license` (the license file's path in that repository), an empty `commit`, and an empty `skills` list.

The statusline runs from `src/statusline.ts` with bun, so there is no build step. End users need bun on `PATH`, which the MCP bundle already requires.

## License

MIT
