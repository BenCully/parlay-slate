---
name: changelog-entry
description: Write a CHANGELOG.md/changelog.md entry in this repo's format (America/Chicago heading, required facts, one entry per change). Use whenever a change lands and needs its log entry, or when asked to document a change.
---

# Changelog entry

1. File: `CHANGELOG.md` once renamed (Phase 3 of the agent-friendly
   plan), otherwise `changelog.md`. Newest entries go at the top, below
   the format note.
2. Heading: America/Chicago ISO time with offset, no milliseconds:
   `## YYYY-MM-DDTHH:MM:SS-06:00` (`-05:00` during daylight time).
   Get it with `TZ=America/Chicago date '+%Y-%m-%dT%H:%M:%S%z'` and insert
   the colon in the offset. Older UTC `...Z` headings stay as written.
3. Body must state:
   - what changed, and anything a later session needs (behavior changes
     called out explicitly);
   - that risk-50 output is unchanged, or exactly how it changed;
   - real verification counts (test suites run, pass counts, timings)
     from the actual run, never copied from an older entry.
4. One entry per phase or change. Docs-only tweaks, typechecks, and
   comment edits get no entry. Plan-file status ticks get no entry.
5. Never include secrets, keys, tailnet addresses, or URLs containing a
   key.
6. Entries older than 60 days move to `docs/changelog/YYYY-MM.md`
   (move the whole entry verbatim, newest first within the month file).
