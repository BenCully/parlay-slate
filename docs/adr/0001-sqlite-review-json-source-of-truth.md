# 1. SQLite Review index over JSON slates as the source of truth

Date: 2026-12-13 · Status: accepted

## Context and problem statement

Graded history, lessons, and analytics need queries across many saved
slates (calibration, hit ratios, tags), but the product's durable artifact
is the saved slate JSON that the TUI, web UI, and compare already read.

## Decision drivers

- Saved JSON must keep opening in old readers and replay tools.
- Analytics questions are relational and cross-run.
- No server or hosted database: this is a local, single-user tool.

## Decision outcome

Chosen option: "SQLite (`runs/review/parlay-review.sqlite`) as a derived
index; saved JSON remains the source of truth", because the index can be
rebuilt from JSON at any time (`npm run review -- import`,
`rebuild-analytics`) while JSON stays portable.

### Consequences

- Good: Review can be deleted and rebuilt; slates stay diffable files.
- Bad: two representations to keep in sync; import must stay idempotent.
- Follow-up: schema changes are append-only numbered migrations
  (`review/migrations.ts`); never edit a landed migration.
- Follow-up: Review never feeds decisions. It reads recorded gates and
  grades outcomes; runs never read the DB back for a gate.
