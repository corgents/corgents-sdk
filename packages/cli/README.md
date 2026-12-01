# corgents

The Corgents CLI. Scaffolds Corgents in a Node/Express project, generates actions from your routes, and installs a skill so coding agents (Claude Code, Codex, Cursor) know how to write Corgents actions.

```bash
npm install -D corgents
npx corgents init
```

| Command | What it does |
|---|---|
| `corgents init` | Create `corgents/index.js`, `corgents/actions/`, `corgents/actions.json` (JS, ESM or TS to match the project) and install the skill. Flags: `--no-skill`, `--skill-only`, `--agents claude,agents` |
| `corgents generate` | Scan routes and write `corgents/actions.json`; edited descriptions are kept. Flags: `-p <project>`, `-o <dir>` |
| `corgents skill` | Install or update the coding-agent skill only |
| `corgents list` | Print the actions in `corgents/actions.json` |
| `corgents export --format mcp` | Write an MCP tool manifest (`mcp.json`) |
| `corgents knowledge push` / `pull` | Upload `corgents/knowledge/*.md` to your project's knowledge base, or download it. Push mirrors the folder; knowledge added in the dashboard is not affected |

## The coding-agent skill

- `.claude/skills/corgents/SKILL.md` for Claude Code.
- A section in `AGENTS.md` between `<!-- corgents:start -->` and `<!-- corgents:end -->` for Codex, Cursor and other agents. Existing content is never modified, and re-running is idempotent.

The template is [`templates/SKILL.md`](templates/SKILL.md). For writing actions by hand, see [Actions](../../docs/actions.md).
