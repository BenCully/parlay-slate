# Review rules

Local SQLite index of saved slates, grades, lessons, and analytics facts.
Saved JSON is the source of truth; the DB is an index over it.

## Basics

- DB file: `runs/review/parlay-review.sqlite` (gitignored output).
- Commands: `npm run review -- import|fetch|report|backup|playbook|
  rebuild-analytics`. `import` reads saved JSON in; `fetch` grades finished
  games from ESPN; `backup` writes a consistent copy under
  `runs/review/backups/` and keeps the newest 14; `playbook` writes
  `runs/review/PLAYBOOK.md`.
- `PARLAY_REVIEW_DB=0` turns the DB off entirely. The forked slate worker
  always gets that value (see `server/AGENTS.md`).
- Review never imports `decisions/judge.ts` and never changes a gate. It
  reads the gates each run recorded on its slate.

## Schema and migrations

- Migrations are appended in `review/migrations.ts` and numbered; never
  edit a landed migration. Add the next number and keep old readers able
  to open newer files only where the code already promises that.
- Migration 7 adds nullable `clv_pct` and `beat_close` on legs (and the
  analytics fact copy). Grade writes them from `grading/clv.ts`. Null
  means no closing record. Analytics averages only legs that have a CLV.
- Migration 8 adds nullable `weather_on` on runs and facts, and nullable
  `context_on` and `back_to_back` on legs and facts. A missing `weather`
  block imports as off, the same as `enabled` not strictly true, and the
  weather breakdown labels that `off` rather than `not recorded`.
  `context_on` reads only slate `propContext` and `starters`. A schedule
  spot or an injury array does not set it. `back_to_back` still reads
  `decision.schedule.backToBack`. Null on those two means the save did not
  record the flag. Analytics can also group by book and CLV sign. These
  flags do not change a gate.
- Import is idempotent over saved slates: re-import updates the same runs,
  legs, and facts instead of duplicating them.

## Risk recording

- Review stores the run level, policy version, saved gates, and each
  leg's `derived_from`. A slate with no `risk` block ran before levels
  existed (level-50 gates); Review records it as risk `null` and shows
  `Pre-risk`.
- Analytics keeps pre-risk runs in their own tier, apart from Balanced
  unless its merge toggle is on (off by default). Tiers: Conservative
  0-34, Balanced 35-64, Aggressive 65-100, Pre-risk.
- The cutoff lens and its banner read each run's saved verify gate.
- Derived spread flips (`derivedFrom: 'spread-flip'`) are graded as the
  bet the slip showed, shown separately, and stay out of ordinary Take
  counts.
