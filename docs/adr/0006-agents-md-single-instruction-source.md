# 6. AGENTS.md as the single instruction source; skills in `.agents/skills`

Date: 2026-12-15 · Status: accepted

## Context and problem statement

The root `AGENTS.md` grew to ~35 KB (over Codex's 32 KiB shared budget),
so the rules agents most need were buried in prose and some were already
being truncated. Each harness Ben uses (Codex, Claude Code, Cursor)
reads AGENTS.md, but skill discovery paths differ.

## Decision drivers

- Root-to-leaf instruction chain must stay under 24 KiB (Codex budget).
- Procedures are used occasionally; facts are needed every session.
- One file to keep true; no per-harness copies to drift.

## Decision outcome

Chosen option: "A short root `AGENTS.md` (<=150 lines, <=16 KiB) plus
nested per-area files, `docs/ARCHITECTURE.md` for the map, here for
decisions, and `.agents/skills/` for procedures", because AGENTS.md is
the one format all three harnesses read (nested nearest-wins).

Skill discovery verified 2026-12-15 against vendor docs: Claude Code
reads project skills from `.claude/skills/<name>/SKILL.md` and supports
symlinked skill folders, and reads `AGENTS.md` directly (v2.1.277+);
Codex uses the repo `.agents/skills/` convention, and OpenCode picked
the skills up from `.agents/skills/` live in the session that created
them. This repo therefore keeps skills in `.agents/skills/` and
symlinks each skill into `.claude/skills/` and `.cursor/skills/`
(Cursor path provided as a symlink; not re-verified live in Cursor for
this change).

### Consequences

- Good: root rules load reliably everywhere; nested files load on demand
  for the area being edited; `test/agents-guard.test.ts` enforces sizes,
  line lengths, chain bytes, and the preserved paid-run sentence.
- Bad: symlinks assume a POSIX checkout (macOS/Linux, which this repo
  targets); a Windows clone without `core.symlinks` gets text stubs.
- Follow-up: never add `CLAUDE.md`, `.cursor/rules`, or Copilot copies.
  When a harness drops a path, remove its symlink in the same change.

Addendum 2026-12-15 (Phase 6): deterministic agent hooks now back the
prose rules. `.claude/hooks/block-paid.sh` (wired in
`.claude/settings.json`, mirrored for Cursor in `.cursor/hooks.json`)
denies paid entrypoints (`npm run slate`, dated `npm start`,
`review -- fetch`, `PARLAY_OFFLINE=0`) before Claude/Cursor Bash runs;
the `core/network.ts` gate remains the backstop everywhere else.
Lefthook's beta `ai:` wiring was checked the same day and skipped: it
is still labelled beta. `.devcontainer/` pins the Node 26 environment
with `PARLAY_OFFLINE=1` so a fresh container runs the full check suite
with no paid network reachability required.

Follow-up 2026-12-15: the Cursor mirror now runs through
`.cursor/hooks/block-paid.sh`, which translates the shared script's
Claude-format deny into Cursor's `preToolUse` output schema
(`permission`/`user_message`/`agent_message`, with an explicit `allow`
otherwise) — the shared Claude script alone emitted the wrong schema
for Cursor and nothing at all for allowed commands. Verified offline
against the current Cursor hooks docs and `test/hook-paid.test.ts`;
still not live-verified in a Cursor agent session: the installed
`cursor agent` CLI reports itself outdated and offers no headless hook
test mode, so the live check remains outstanding. Lefthook's `ai:`
docs were rechecked the same day and are still labelled beta, so the
skip stands.
