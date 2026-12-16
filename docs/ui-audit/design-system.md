# Design-system audit — Parlay Slate (web)

Cross-cutting inventory of every token, raw color/spacing/type/radius/shadow/motion
value, button/badge variant, table style, and glass treatment under
`web/src/styles/*`, `web/src/components/*.module.css`,
`web/src/features/**/*.module.css`, and `web/src/motion/*.ts(x)`, plus the
component files named in the brief (`Button.tsx`, `Badge.tsx`, `sport-accent.ts`,
`StateView`/`Skeleton`/`TabBar`/`SegmentedControl`/`DetailDialog`).

- Branch: `ui-refinement-plan`. No code was changed for this audit; no paid run
  was started. Risk-50 gates (0.60 favorite / 0.80 verify, `shared/risk.ts`) are
  untouched and out of scope.
- Decision colors verified **unchanged and correct** against `ui-polish-plan.md`
  ("Take stays `#72e6ba`, Lean `#f3c66c`, Pass neutral, No call `#f28f91`",
  ui-polish-plan.md:45): tokens `--take`/`--lean`/`--pass`/`--call` at
  `web/src/styles/tokens.css:15-18`, badge tones at
  `web/src/components/badge.module.css:18-27`. Findings that touch these colors
  flag semantics only; none proposes changing a hex.
- Method: `grep`/scripted counts over the 22 CSS files (3,592 lines) and
  non-test TS/TSX. Counts below are
  `var(--x)` occurrences *including* `tokens.css` internal uses, hex/rgba
  occurrences, and per-declaration tallies. Every claim cites `file:line` or a
  screenshot in `docs/ui-audit/shots/`.
- Live visual anchors: `docs/ui-audit/shots/slate-home/1440.png`,
  `docs/ui-audit/shots/slate-home/390.png`,
  `docs/ui-audit/shots/review-run/1440.png`,
  `docs/ui-audit/shots/analytics/1440.png`,
  `docs/ui-audit/shots/compare/1440.png`,
  `docs/ui-audit/shots/intel/1440.png`,
  `docs/ui-audit/shots/settings/1440.png`,
  `docs/ui-audit/shots/runs-new/1440.png`.

**Result: no P0.** No decision color, gate, or text/background pair on a solid
surface is wrong (computed contrast, §2 DS-02 note). The problems are
duplication and dead tokens: 16 of 66 tokens have zero `var()` uses, the
7-step spacing scale is almost unused while raw px dominate, and features
re-implement fields, pills, cards, and tables that already exist as components.

---

## 1. Token inventory

### 1.1 `web/src/styles/tokens.css` — all 66 `:root` tokens (tokens.css:1-69)

`#uses` = `var(--token)` occurrences across all 22 CSS files (485 total refs to
defined tokens). Files column lists every file containing a use.

| Token | Value | #uses | Files |
|---|---|---|---|
| `--bg` | `#0b0f14` | 3 | features/analytics/analytics.module.css, features/slate/slate.module.css, styles/tokens.css |
| `--rail` | `#10161d` | 3 | components/badge.module.css, styles/tokens.css |
| `--panel` | `#151d26` | 6 | features/review/review.module.css, features/runs/runs.module.css, styles/tokens.css |
| `--raised` | `#1c2733` | 1 | features/odds/odds.module.css |
| `--border` | `#2a3745` | 15 | components/tab-bar.module.css, features/analytics/analytics.module.css, features/compare/compare.module.css, features/intelligence/intelligence.module.css, features/review/review.module.css, features/runs/runs.module.css |
| `--border-strong` | `#3e5164` | 4 | features/analytics/analytics.module.css, features/compare/compare.module.css, features/slate/slate.module.css |
| `--text` | `#f3f7fa` | 59 | components/badge.module.css, components/button.module.css, components/data-notice.module.css, components/dialog.module.css, components/skeleton.module.css, components/state-view.module.css, components/tab-bar.module.css, features/analytics/analytics.module.css, features/compare/compare.module.css, features/intelligence/intelligence.module.css, features/odds/odds.module.css, features/review/review.module.css, features/runs/runs.module.css, features/settings/settings.module.css, features/slate/crest.module.css, features/slate/slate.module.css, features/slate/tickets.module.css, styles/tokens.css, styles/ui.module.css |
| `--muted` | `#a7b5c5` | 76 | components/data-notice.module.css, components/state-view.module.css, components/tab-bar.module.css, features/analytics/analytics.module.css, features/compare/compare.module.css, features/intelligence/intelligence.module.css, features/odds/odds.module.css, features/results/results.module.css, features/review/review.module.css, features/runs/runs.module.css, features/settings/settings.module.css, features/slate/slate.module.css, features/slate/tickets.module.css, styles/tokens.css, styles/ui.module.css |
| `--faint` | `#93a5ba` | 23 | components/tab-bar.module.css, features/compare/compare.module.css, features/intelligence/intelligence.module.css, features/odds/odds.module.css, features/slate/slate.module.css, features/slate/tickets.module.css, styles/ui.module.css |
| `--accent` | `#72e6ba` | 27 | components/button.module.css, features/analytics/analytics.module.css, features/compare/compare.module.css, features/intelligence/intelligence.module.css, features/results/results.module.css, features/review/review.module.css, features/runs/runs.module.css, features/slate/slate.module.css, features/slate/tickets.module.css, styles/ui.module.css |
| `--accent-ink` | `#082218` | 6 | components/badge.module.css, components/button.module.css, features/intelligence/intelligence.module.css, features/results/results.module.css, styles/ui.module.css |
| `--ice` | `#78bfff` | 12 | components/sport-icon.module.css, components/tab-bar.module.css, features/intelligence/intelligence.module.css, features/slate/slate.module.css, styles/tokens.css, styles/ui.module.css |
| `--take` | `#72e6ba` | 10 | components/badge.module.css, features/compare/compare.module.css, features/intelligence/intelligence.module.css, features/review/review.module.css, features/slate/slate.module.css |
| `--lean` | `#f3c66c` | 10 | components/badge.module.css, features/compare/compare.module.css, features/intelligence/intelligence.module.css, features/slate/slate.module.css, styles/ui.module.css |
| `--pass` | `#a7b5c5` | 2 | features/compare/compare.module.css, features/slate/slate.module.css |
| `--call` | `#f28f91` | 15 | components/badge.module.css, features/intelligence/intelligence.module.css, features/review/review.module.css, features/slate/slate.module.css |
| `--danger` | `#f28f91` | 6 | components/data-notice.module.css, features/review/review.module.css, features/runs/runs.module.css, features/slate/slate.module.css, styles/ui.module.css |
| `--focus` | `#72e6ba` | 4 | features/runs/runs.module.css, styles/tokens.css, styles/ui.module.css |
| `--shadow` | `0 10px 28px rgba(0, 0, 0, 0.35)` | 0 | — |
| `--sans` | `"Avenir Next", "Segoe UI", sans-serif` | 8 | features/odds/odds.module.css, features/slate/slate.module.css, styles/tokens.css, styles/ui.module.css |
| `--mono` | `ui-monospace, "SFMono-Regular", Menlo, monospace` | 5 | features/odds/odds.module.css, features/settings/settings.module.css, features/slate/slate.module.css, styles/ui.module.css |
| `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | 18 | components/button.module.css, components/data-notice.module.css, components/tab-bar.module.css, features/compare/compare.module.css, features/runs/runs.module.css, features/slate/slate.module.css, styles/tokens.css, styles/ui.module.css |
| `--ease-in` | `cubic-bezier(0.55, 0, 1, 0.45)` | 0 | — |
| `--dur-press` | `80ms` | 1 | components/button.module.css |
| `--dur-hover` | `180ms` | 5 | components/button.module.css, styles/tokens.css, styles/ui.module.css |
| `--dur-fast` | `160ms` | 4 | components/data-notice.module.css, components/tab-bar.module.css |
| `--dur-base` | `200ms` | 1 | features/runs/runs.module.css |
| `--dur-enter` | `240ms` | 1 | components/button.module.css |
| `--dur-exit` | `160ms` | 0 | — |
| `--dur-scene` | `400ms` | 0 | — |
| `--dur-filter` | `150ms` | 2 | features/compare/compare.module.css |
| `--space-1` | `4px` | 0 | — |
| `--space-2` | `8px` | 0 | — |
| `--space-3` | `12px` | 1 | features/results/results.module.css |
| `--space-4` | `16px` | 2 | features/analytics/analytics.module.css, features/review/review.module.css |
| `--space-5` | `24px` | 0 | — |
| `--space-6` | `32px` | 0 | — |
| `--space-7` | `48px` | 0 | — |
| `--radius-control` | `8px` | 20 | components/button.module.css, components/dialog.module.css, features/analytics/analytics.module.css, features/compare/compare.module.css, features/results/results.module.css, features/review/review.module.css, features/runs/runs.module.css, features/slate/slate.module.css, features/slate/tickets.module.css, styles/ui.module.css |
| `--radius-panel` | `14px` | 16 | components/skeleton.module.css, components/state-view.module.css, features/analytics/analytics.module.css, features/compare/compare.module.css, features/intelligence/intelligence.module.css, features/review/review.module.css, features/runs/runs.module.css, features/settings/settings.module.css, features/slate/slate.module.css, features/slate/tickets.module.css, styles/ui.module.css |
| `--row-pad-y` | `8px` | 2 | features/slate/slate.module.css |
| `--row-pad-x` | `12px` | 1 | features/slate/slate.module.css |
| `--row-min-h` | `48px` | 2 | components/skeleton.module.css, features/slate/slate.module.css |
| `--raise` | `var(--glass-fill)` | 0 | — |
| `--sunken` | `rgba(8, 12, 16, 0.55)` | 9 | features/analytics/analytics.module.css, features/review/review.module.css, features/runs/runs.module.css |
| `--line` | `rgba(243, 247, 250, 0.16)` | 1 | features/slate/slate.module.css |
| `--glass-fill` | `rgba(18, 26, 36, 0.62)` | 21 | components/badge.module.css, components/skeleton.module.css, components/tab-bar.module.css, features/analytics/analytics.module.css, features/slate/crest.module.css, features/slate/slate.module.css, styles/tokens.css |
| `--glass-sunken` | `rgba(8, 12, 18, 0.55)` | 9 | features/odds/odds.module.css, features/results/results.module.css, features/slate/slate.module.css, styles/tokens.css |
| `--glass-edge` | `rgba(243, 247, 250, 0.16)` | 26 | components/badge.module.css, components/dialog.module.css, components/skeleton.module.css, components/tab-bar.module.css, features/analytics/analytics.module.css, features/compare/compare.module.css, features/intelligence/intelligence.module.css, features/odds/odds.module.css, features/results/results.module.css, features/review/review.module.css, features/settings/settings.module.css, features/slate/crest.module.css, features/slate/slate.module.css, styles/tokens.css, styles/ui.module.css |
| `--glass-edge-top` | `rgba(243, 247, 250, 0.42)` | 17 | components/badge.module.css, components/skeleton.module.css, components/tab-bar.module.css, features/intelligence/intelligence.module.css, features/slate/crest.module.css, features/slate/slate.module.css, features/slate/tickets.module.css, styles/tokens.css, styles/ui.module.css |
| `--glass-shadow` | `0 10px 28px rgba(0, 0, 0, 0.35)` | 14 | components/tab-bar.module.css, features/intelligence/intelligence.module.css, features/slate/slate.module.css, features/slate/tickets.module.css, styles/tokens.css, styles/ui.module.css |
| `--glass-shadow-lift` | `0 16px 36px rgba(0, 0, 0, 0.48)` | 1 | styles/tokens.css |
| `--glass-blur` | `blur(18px) saturate(1.35)` | 6 | components/tab-bar.module.css, features/slate/crest.module.css, features/slate/slate.module.css, styles/tokens.css |
| `--accent-2` | `var(--ice)` | 0 | — |
| `--display` | `var(--sans)` | 0 | — |
| `--px` | `50%` | 0 | — |
| `--py` | `0px` | 0 | — |
| `--ex` | `50%` | 1 | styles/tokens.css |
| `--ey` | `0px` | 1 | styles/tokens.css |
| `--rim` | `-18deg` | 2 | styles/tokens.css |
| `--sheen` | `0` | 0 | — |
| `--scroll` | `0` | 0 | — |
| `--room-mint` | `radial-gradient(130% 46% at 8% -12%, rgba(114, 230, 186, 0.26), transparent 64%)` | 2 | styles/tokens.css |
| `--room-ice` | `radial-gradient(78% 42% at 112% -6%, rgba(120, 191, 255, 0.18), transparent 66%)` | 2 | styles/tokens.css |
| `--room-floor` | `radial-gradient(90% 36% at 50% 118%, rgba(114, 230, 186, 0.1), transparent 70%)` | 1 | styles/tokens.css |
| `--room-base` | `linear-gradient(180deg, #141c26 0%, #0b0f14 46%, #0c1218 100%)` | 1 | styles/tokens.css |

16 tokens at 0 uses: `--shadow`, `--ease-in`, `--dur-exit`, `--dur-scene`,
`--space-1/2/5/6/7`, `--raise`, `--accent-2`, `--display`, `--px`, `--py`,
`--sheen`, `--scroll`. Caveat: `--px/--py/--ex/--ey/--rim` are *written* by JS
(`web/src/motion/sheen.ts:32-36`); of those, only `--ex/--ey` (tokens.css:199)
and `--rim` (tokens.css:255,264) are ever *read* — see DS-11.

Runtime/local custom properties not in `:root`: `--rail-h` (7 `var()` refs,
set by `AppShell` JS), `--ctx-h` (slate.module.css:300,629), `--rim-fade`
(tokens.css:177 default `26px`, overridden `6px` at crest.module.css:10),
`--sport-accent` (TabBar.tsx:100), and TabBar marker vars `--x/--y/--w/--h/--i`
(TabBar.tsx:96-99,119; tab-bar.module.css:69,131-159).

Token redefinition axes (all in tokens.css): `[data-transparency='reduced']`
remaps `--glass-fill→--panel`, `--glass-sunken→--rail`, `--glass-blur→none`,
`--room-*→none` (tokens.css:71-78); `[data-density='compact']` remaps
`--row-pad-y/x`, `--row-min-h` (tokens.css:80-84).

### 1.2 Raw color census (outside token definitions)

CSS hex: 25 distinct / 40 occurrences. Outside `tokens.css` the only hexes are:
`#2a2108` ×2 (badge.module.css:19, intelligence.module.css:98), `#2a0d0e` ×2
(badge.module.css:27, intelligence.module.css:99), `#7ce3c8` ×2
(slate.module.css:107,111 — a `var(--accent, …)` fallback), and
`#d7eeff/#e7fff4/#fff4d4/#ffd8d8/#082033` ×1 each
(intelligence.module.css:90-97). `#000` ×8 is mask-only (tokens.css:206-215).

CSS `rgba()`: 34 distinct / 48 occurrences. Token-defining and glass-internal
literals (tokens.css:200-203,255,264,303,325,328,343-356) are legitimately
inside the token file; outside it: `rgba(255,255,255,0.48)` gloss
(button.module.css:34), `rgba(13,19,27,0.94)` + `rgba(5,8,12,0.62)` dialog
(dialog.module.css:22,25), `rgba(214,255,238,0.55)` + `rgba(255,255,255,0.85)`
glow (intelligence.module.css:66, copied from tokens.css:256),
`rgba(6,10,15,0.88)` duplicated (tokens.css:343, ui.module.css:402),
`rgba(11,15,20,0.35/0.92)` fades (slate.module.css:296,506),
`rgba(0,0,0,0.4)` meter tick (slate.module.css:448),
`rgba(8,12,16,0.72)` rail clock (ui.module.css:242).

`color-mix()`: 9 distinct shapes / 24 occurrences. Token-internal:
`--glass-fill 86%+white` ×8 (reduced-motion hover, tokens.css:294-369),
`--text` tracks ×4, `--muted` scrollbar ×3. Feature: accent press tints
`18%/12%` (compare.module.css:114,117; slate.module.css:107,111),
book tints 24%/28% (intelligence.module.css:90-93), lean hit 30%
(slate.module.css:478), glass-fill 72% (slate.module.css:165), muted 40%
(odds.module.css:39).

TS hexes adjacent to the token system (outside the audited CSS scope but
duplicating it): `features/sport-accent.ts:5-10` (6 sport hexes, §DS-12),
`features/sport-accent.ts:13` `PANEL='#151d26'` = `--panel`,
`art/palette.ts:3,6,11,25,26` (`night/raised/mint/text/mute` = `--panel/--raised/
--accent/--text/--muted`), `app/rail-orb.ts:4-12` 9 rainbow hexes (intentional
orb tint cycle), `art/SportArt.tsx` illustration hexes. SVG in charts uses
tokens correctly: `var(--line)`, `var(--border-strong)`, `var(--muted)`,
`var(--ice)` (charts.tsx:118,123,196-197,206-214) — but model and market are
both `var(--ice)` when no accent is passed (charts.tsx:196-197), distinguished
only by circle-vs-square markers (charts.tsx:227-248).

### 1.3 Type census

No font-size tokens exist. `font-size:` — 16 distinct / 124 declarations:
`13px` ×43 (9 files), `14px` ×23 (11), `12px` ×21 (7), `16px` ×9 (6), `15px` ×6
(4), `20px` ×3, `32px` ×3, `18px` ×3, `11px` ×3, `8px` ×2, `26px` ×2, `10px` ×2,
`0.45em/7px/22px/28px` ×1 each. Chart SVG labels are `7px/8px` in viewBox units
(analytics.module.css:86-88; scaled by the SVG, not CSS px).

`font-weight:` — 5 distinct / 43: `650` ×36 (12 files, the de-facto semibold),
`700` ×3 (compare.module.css:125, slate.module.css:377,397), `600` ×2
(analytics.module.css:44, compare.module.css:139), `550` ×1
(intelligence.module.css:244), `400` ×1 (slate.module.css:410).

`letter-spacing:` 6 distinct / 14 (`0.06em` ×4, `-0.02em` ×3, `0.02/0.08/-0.03em`
×2, `0.04em` ×1). `line-height:` 10 distinct / 19 (`1.3` ×5, others ≤2).

Headings have no classes: page title is duplicated — `.pageTitle`
(ui.module.css:483-493, 32px/650/-0.03em/1.15) and slate `.title`
(slate.module.css:39-46, 32px/650/-0.03em/1.1) — while section heads diverge:
StateView title 20px (state-view.module.css:17), ticket card `h2` 20px
(tickets.module.css:41), settings `h2` 18px (settings.module.css:10),
intelligence `h2/h3` 18px (intelligence.module.css:133). A global
`h1,h2,h3 {650/-0.02em}` exists only inside ui.module.css:624-630.

### 1.4 Spacing census (the headline numbers)

`--space-1…7` (tokens.css:34-40): 3 total uses (`--space-4` ×2 →
analytics.module.css:1, review.module.css:1; `--space-3` ×1 →
results.module.css:4). Everything else is raw px:

- `gap:` 25 distinct / 177 — `8px`×60, `12px`×25, `6px`×23, `10px`×15, `4px`×14,
  `2px`×8, `16px`×5 …
- `padding:` 41 distinct / 109 — `0`×17, `12px 14px`×7, `16px`×7, `12px`×7,
  `8px 12px`×7, `0 12px`×6, `8px 10px`×6 …
- `margin:` 22 distinct / 119 — `0`×68, `0 0 12px`×15, `0 0 8px`×7, `8px 0 0`×7 …
- All px values: 82 distinct / 1,088 occurrences. Top: `8px`×152, `12px`×145,
  `1px`×80, `10px`×64, `4px`×56, `16px`×55, `44px`×47, `14px`×47, `13px`×43.
  `min-height:44px` appears 38× (plus `min-width:44px` ×5) with no token,
  despite the Settings density copy promising a "44px floor"
  (docs/ui-audit/00-inventory.md:60).
- The common raw steps that have **no** space token: `6px` (gap ×23),
  `10px` (gap ×15, padding×4+), `14px` (padding `12px 14px` ×7).

### 1.5 Radius, shadow, glass census

`border-radius:` 15 distinct / 85: `var(--radius-control)` ×20,
`999px` ×18 (no `--radius-pill` token), `var(--radius-panel)` ×16, `12px` ×7,
`10px` ×6, raw `8px` ×4 (= `--radius-control` retyped), `50%` ×3, `16px` ×2,
`0/inherit` ×2, `18px 18px 0 0`, `6px`, `3px`, `2px`, `1px` ×1 each.

`box-shadow:` 23 distinct / 37: `none` ×5, `inset 0 1px 0 var(--glass-edge-top)`
×4, full glass shadow ×4, `inset 3px 0 0 var(--accent), …` ×4, plus 13 one-offs
(sticky `0 18px 24px rgba(0,0,0,0.48)` tokens.css:347, frost
`0 16px 28px rgba(0,0,0,0.5)` tokens.css:356, meter tick, whisker, …).

Glass treatment (tokens.css:170-376) is one system with these treatments:
base `[data-pane]/[data-glass]` (glass-fill bg, 1px glass-edge, glass-shadow +
inset top edge, blur 18px saturate 1.35); `sunken` variant (glass-sunken bg);
`::before` specular rim on `[data-glass]` only (radial at `--ex/--ey`, masked
to edges via `--rim-fade`, 160ms literal fade, tokens.css:192-226); hover lift
`translateY(-1px)` + `--glass-shadow-lift` except `[data-glass='still']`
(tokens.css:267-271); input double-gradient border trick + conic hover rim
(tokens.css:228-265); `[data-scene]` room-gradient pane (tokens.css:324-329);
`[data-sticky]` frost (tokens.css:339-348) and mobile `[data-frost]`
(tokens.css:350-358, saturate 1.55 vs sticky 1.5); no-backdrop-filter fallback
to solid `--panel/--rail` (tokens.css:274-283); reduced-transparency fallback
(tokens.css:71-78,373-376). Manual re-implementations outside hex token rule:
crest disc (crest.module.css:17-21), sport marker (tab-bar.module.css:135-137),
slate status blur (slate.module.css:260), skeleton bars with glass colors but
no blur (skeleton.module.css:22-25). The dialog opts out: solid
`rgba(13,19,27,0.94)` over `data-pane` (dialog.module.css:22) — consistent
with ui-polish-plan.md:41 ("dark enough to read, which should stay").

`backdrop-filter:` 23 lines matching: `var(--glass-blur)` ×6 sites, literal
`blur(18px) saturate(1.5)` ×3 (tokens.css:345, ui.module.css:403 sticky banner
duplicating tokens.css:343-346), `saturate(1.55)` ×1 (tokens.css:354),
`none` in reduced/fallback rules.

### 1.6 Motion census

CSS tokens (tokens.css:24-33): `--ease-out` ×18 uses, `--ease-in` ×0;
`--dur-press 80ms` ×1, `--dur-hover 180ms` ×5, `--dur-fast 160ms` ×4,
`--dur-base 200ms` ×1, `--dur-enter 240ms` ×1, `--dur-exit 160ms` ×0,
`--dur-scene 400ms` ×0, `--dur-filter 150ms` ×2.

Raw CSS durations outside tokens: rim fade `160ms` literal (tokens.css:221),
`bandIn 240ms` (slate.module.css:175), `chipIn 280ms` + `calc(var(--i)*32ms)`
delay (tab-bar.module.css:68-69), skeleton `pulse 1.1s ease-in-out`
(skeleton.module.css:61), title `titleDraw 700ms` + `titleFlow 6s linear`
(ui.module.css:515). Six `@keyframes` total: `gloss` (button.module.css:45),
`pulse` (skeleton.module.css:75), `chipIn` (tab-bar.module.css:72), `bandIn`
(slate.module.css:178), `titleDraw/titleFlow` (ui.module.css:518,523).
Transitions: 29 declarations, 9 of them `animation:none` / 6 `transition:none`
(reduced-motion kills).

TS `MOTION` (animate.ts:7-18) **diverges** from the CSS tokens:
`hover:120` (CSS 180), `enter:220` (CSS 240), `marker:180` (TabBar marker CSS
uses `--dur-fast` 160, tab-bar.module.css:125), `drawer:240`, `scene:400`,
`filter:150` — of these, `hover/marker/drawer/scene/filter` have **zero uses**
outside animate.ts (only `enter`, `exit`, `stagger`, `staggerCap` are read:
animate.ts:48,58,67,71; DetailDialog.tsx:66; DecisionList.tsx:50-51).
`EASE_OUT/EASE_IN` duplicate tokens.css:24-25 as strings (animate.ts:3-4).
JS-driven entrances: `fadeRise` (AppShell.tsx:159, DetailDialog.tsx:51,
ComparePage.tsx:136, DisplaySettings.tsx:24, TicketPanel.tsx:47), `fadeOut`
(DetailDialog), `staggerIn` (DecisionList.tsx:51). Literals: reduced enter
`160ms linear` (animate.ts:41), reduced exit `80` (animate.ts:58,
DetailDialog.tsx:66 `+40` fudge), CopyButton copied-state timer `1800ms`
(CopyButton.tsx:21). Sheen JS writes `--px/--py/--ex/--ey/--rim` on every
pointermove (sheen.ts:32-36) — see DS-11.

Reduced-motion/Pause boilerplate: 79 CSS lines mention `data-motion='reduced'`
/ `data-paused='on'` / `prefers-reduced-motion` (skeleton 20, tab-bar 17,
tokens 15, ui 8, button 6, …), repeating the same 3-selector incantation.

### 1.7 Breakpoints

`@media (hover:hover)` ×11, `prefers-reduced-motion` ×8,
`max-width:799px` ×8 (the canonical shell breakpoint), `max-width:720px` ×4,
`max-width:729px` ×4, `forced-colors` ×3, `max-width:899px` ×2,
`min-width:800px` ×2, `max-height:499px` ×2 — then 19 singletons:
699 (dialog.module.css:59), 730–799 (tab-bar.module.css:97), 721 + 721–799
(runs.module.css:115,122), 1023/1024 + 1280 (review.module.css:83,87,121),
560 (analytics.module.css:91), 599 (slate.module.css:628), 480
(slate.module.css:602), 479 (settings.module.css:38), 1199/1200
(ui.module.css:797, slate.module.css:564), 900 (tickets.module.css:63),
`max-height:500px` (ui.module.css:632), `max-height:799px` (slate.module.css:574),
and one `@container decisions (max-width:640px)` (slate.module.css:633).
Near-identical stacking points (699/720/721/729/730) flip different features
at different widths inside the 720–834 tablet band in the shots
(e.g. `docs/ui-audit/shots/slate-home/834.png` vs `390.png`).

### 1.8 Component variant census

**Button** (`Button.tsx:5`, `button.module.css`): variants `primary` (solid
`--accent`/`--accent-ink`, gloss sweep over `--dur-enter` 240ms,
button.module.css:23-47) and `ghost` (transparent + `data-glass=""` rim/lift,
Button.tsx:13,25). Shared: 44px min, 14px/650, `border-radius:--radius-control`,
`--dur-hover` border transition + `--dur-press` transform, `:active scale(0.98)`,
disabled opacity 0.55 (button.module.css:1-21,53). `ButtonLink` is the same
styles on a `NavLink to:string` only (Button.tsx:16-26) — no `href`/`download`.
Usage: 61 `<Button` + 38 `ButtonLink` refs (non-test). Bypasses: 9 raw
`<button>` outside the primitives (AppShell.tsx:204 menu, :265 sign-out,
RailWidget.tsx:35 orb touch, DetailDialog.tsx:127 close, SlateView.tsx:592,
ComparePage.tsx:368, DecisionList.tsx:159, TicketPanel.tsx:75,112), plus two
hand-rolled button clones: `.exportLink` (analytics.module.css:55-69, used
AnalyticsPage.tsx:187, SportAnalyticsPage.tsx:142) and `button.deleteBtn`
override (intelligence.module.css:239-245, applied to ghost Buttons at
ParlayIntelligenceView.tsx:484,485,488).

**Badge** (`Badge.tsx:4-7`, `badge.module.css`): tones `take/lean/pass/call/
neutral`; `pass` and `neutral` share one rule (badge.module.css:20-26). 19
TSX uses. Bypassed by ≥7 pill systems: slate `.count/.countChip`
(slate.module.css:77-112), compare `.chip/.chipButton` (compare.module.css:88-118,
comment "following the slate CountStrip pattern" :79), slate `.bookChip`
(slate.module.css:139-150) and near-identical `.provChip` (:539-550, same file),
intelligence `.bookChip/.stateChip` (intelligence.module.css:80-99), odds `.key`
(odds.module.css:23-35) with a `::after` tooltip (:42-59), review `.pill`
(review.module.css:43, via `ResultPill.tsx`), compare `.swatch`
(compare.module.css:57-63).

**Fields**: ≥5 recipes — ui `.field/.control` (ui.module.css:595-604, gap 6px,
padding 8px 12px, no fill of its own), analytics/review/runs `.field` (gap 4px;
inputs solid `--sunken`+`--border`; analytics inputs have **no padding**,
analytics.module.css:19-25, review/runs use 8px 10px review.module.css:6-14 /
runs.module.css:23-31), compare `.filters` (compare.module.css:1-17, 8px 12px),
slate `.filters` (slate.module.css:209-225, 8px 12px), intelligence
`.editor/.model/.search/.picker/.field` (intelligence.module.css:34-45,
161,227,263-268, incl. a literal font stack at :198 duplicating `--mono`).
Two fill systems coexist: `data-glass="sunken"` inputs (SlateView.tsx:363,380,
ComparePage.tsx:289, NewRunForm.tsx:242-264, DisplaySettings.tsx:80,
intelligence passim) vs solid `--sunken` inputs with no `data-glass`
(AnalyticsPage.tsx:149-183, ReviewRunFilters.tsx, RunHistory.tsx fields).
NewRunForm selects carry **both** (runs.module.css:23-31 solid + `data-glass`
at NewRunForm.tsx:251), so two rules fight over border/background.

**Tables**: 4 styles — analytics `.table` (analytics.module.css:49-50,
padding 8px, caption 600 at :44, header cells unstyled = body size),
review `.table` (review.module.css:48-49, padding 8px, `vertical-align:top`,
`overflow-wrap:anywhere`, plus a <1024px card transform :87-117),
compare `.sportTable` (compare.module.css:64-77, padding 6px 8px, muted 13px,
`border-bottom: glass-edge`, max-width 420px), slate `.altTable`
(slate.module.css:554-559, padding 5px 10px 5px 0, `border-top: glass-edge`,
th faint 12px/650). The slate board itself is a div grid (`.head/.row`
slate.module.css:263-357), not a table.

**Cards/surfaces**: glass `data-pane` (most), solid `--panel`+`--border`
(review.module.css:25-32 `.card`, :58-66 `.whatif`, runs.module.css:101-111
`.summary`, review mobile table rows :100-108), border-only transparent
(analytics.module.css:27-39 `.card`, :48 `.tile`), `cardFrame/rowCard`
(ui.module.css:329-337,378-383) mixed with `data-glass` at call sites
(RunHistory.tsx:158, SavedOddsView.tsx:58). Critical banners ×3:
DataNotice `.critical` (data-notice.module.css:1-7, on `data-pane`),
ui `.critical` (ui.module.css:587-593 — no TSX consumer found),
slate `.status` (slate.module.css:253-261, glass + blur duplicate).

**Tabs/dialogs/state**: `TabBar` 3 variants (`sport/league/segment`,
TabBar.tsx:6,87-103) with 3 marker treatments (tab-bar.module.css:128-160);
`SegmentedControl` is a 15-line wrapper forcing `variant="segment"`
(SegmentedControl.tsx:14). `ResultsSwitch` re-implements a segmented control
as NavLinks with a solid-accent active state (results.module.css:1-24) —
visually unlike TabBar's glass segment marker. `DetailDialog` is the only
dialog primitive (DetailDialog.tsx, dialog.module.css) and `OutcomeDialog`
correctly wraps it (OutcomeDialog.tsx:62). `StateView` is canonical
(59 textual refs); `EmptyState` is a 20-line wrapper with 2 call sites
(ReviewPage.tsx:155,184); `Retry` wraps StateView+ghost Button with 4 uses in 2 files
(ComparePage.tsx:278,279,310, RunHistory.tsx:196). `Skeleton` has 4 variants
(`slate/list/form/compare`, Skeleton.tsx:3); `slate/list/form` share one
composition differing only in a scene div and row count (Skeleton.tsx:21-43).

---

## 2. Findings

Severity: **P0** blocker (wrong decision color/gate, unreadable) · **P1**
visible inconsistency in core surfaces · **P2** drift/duplication that will
compound · **P3** dead code/docs. No P0 found. (Text contrast spot-check,
computed WCAG from token hexes: `--faint` on `--bg` 7.63:1, on `--panel`
6.74:1; `--muted` 9.21/8.14:1; badge inks 10.97/9.93/7.84:1 — all pass on
solid grounds; glass grounds vary with the room gradients behind them.)

### DS-01 · P1 · Spacing scale defined, then ignored
Evidence: `--space-1…7` tokens.css:34-40 with 3 total uses (§1.1); raw
`gap:8px` ×60, `padding:12px 14px` ×7, `min-height:44px` ×38 with no token.
Fix: adopt the existing scale mechanically where values match
(`8px→var(--space-2)`, `12px→var(--space-3)`, `16px→var(--space-4)`,
`24px→var(--space-5)`, `32px→var(--space-6)`); add `--space-06:6px`,
`--space-10:10px`, `--space-14:14px` and `--touch-min:44px` for the steps the
scale lacks (derived from counts in §1.4); delete `--space-7` (0 uses).
Files: `web/src/styles/tokens.css`, then every `*.module.css` (mechanical).

### DS-02 · P1 · Duplicate/alias tokens (same value, 2–3 names)
Evidence (tokens.css): `--accent/--take/--focus` all `#72e6ba` (:12,15,20);
`--call/--danger` both `#f28f91` (:18,19); `--muted/--pass` both `#a7b5c5`
(:10,17); `--shadow` ≡ `--glass-shadow` (:21,53); `--line` ≡ `--glass-edge`
(:48,51); `--sunken rgba(8,12,16,.55)` ≈ `--glass-sunken rgba(8,12,18,.55)`
(:47,50), 9 uses each in disjoint files; `--dur-fast` ≡ `--dur-exit` 160ms
(:28,31); dead aliases `--raise` (:46), `--accent-2` (:56), `--display` (:57).
Fix (values unchanged): keep one hex literal per family and alias the rest —
`--take:var(--accent)`, `--focus:var(--accent)`, `--danger:var(--call)`,
`--pass:var(--muted)`; delete `--shadow`, `--raise`, `--accent-2`,
`--display`, `--dur-exit`, `--line` (charts.tsx:118,206-207 → `var(--glass-edge)`);
merge `--sunken` into `--glass-sunken` (keep `rgba(8,12,18,0.55)`; migrate the
9 `--sunken` uses in analytics/review/runs). Files: tokens.css,
analytics.module.css, review.module.css, runs.module.css, charts.tsx.

### DS-03 · P1 · Two surface systems: glass vs solid panel
Evidence: canonical glass `[data-pane]/[data-glass]` (tokens.css:170-185)
vs solid `--panel`+`--border` cards (review.module.css:31,65,107;
runs.module.css:108) and border-only transparent cards
(analytics.module.css:33,48). Same hierarchy level (run card, lesson card,
summary aside) renders glass on Slate/Runs catalogs and flat-dark in
Review/Analytics — compare `docs/ui-audit/shots/slate-home/1440.png` with
`docs/ui-audit/shots/review-run/1440.png` and `analytics/1440.png`.
Fix: make `data-pane` the default card surface; delete `background:var(--panel)`
+ `border:var(--border)` from review `.card/.whatif`, runs `.summary`,
analytics `.card/.tile` (keep their layout/padding/accent-top rules); reserve
solid fills for dialog (`--dialog-fill`, DS-08), sticky/frost, and inputs.
Files: review.module.css, runs.module.css, analytics.module.css,
ReviewPage.tsx, LessonCard.tsx, WhatIfExplorer.tsx, NewRunForm.tsx,
AnalyticsPage.tsx, SportAnalyticsPage.tsx.

### DS-04 · P1 · Field/input recipe duplicated ≥5×, in two fill systems
Evidence: §1.8 Fields. Analytics inputs lack padding entirely
(analytics.module.css:19-25) while review/runs use 8px 10px and compare/slate
8px 12px; NewRunForm selects get both solid and `data-glass` rules
(runs.module.css:23-31 + NewRunForm.tsx:251).
Fix: promote one `components/Field.tsx` + `field.module.css` (label 13px
`--muted`, control `data-glass="sunken"`, padding 8px 12px, min-height 44px,
`--radius-control`); delete `.field` blocks from ui.module.css:595-604,
analytics.module.css:18-25, review.module.css:5-23, runs.module.css:21-31,
compare.module.css:1-17, slate.module.css:209-225; intelligence keeps only
layout classes (`.editor` grid, `.fieldWrap` paste overlays) and drops its
control rules + literal mono stack (intelligence.module.css:198,227,263-268
→ `var(--mono)`). Files: components/Field.tsx (new), the six modules above,
AnalyticsPage.tsx, SportAnalyticsPage.tsx, ReviewRunFilters.tsx, LessonCard.tsx,
PostmortemPanel.tsx, WhatIfExplorer.tsx, RunReviewPage.tsx, RunHistory.tsx,
NewRunForm.tsx, ComparePage.tsx, SlateView.tsx, DisplaySettings.tsx,
ParlayIntelligenceView.tsx.

### DS-05 · P1 · Badge canonical, pills re-invented ≥7 times
Evidence: §1.8 Badge. Slate `.bookChip` vs `.provChip` are near-copies in one
file (slate.module.css:139-150, 539-550); slate `.countChip` and compare
`.chipButton` are copy-paste pressable pills with identical 18%/12% accent
tints (slate.module.css:90-112, compare.module.css:98-118).
Fix: add `size="sm"` (22–24px) to Badge and absorb static pills
(bookChip/provChip/key/stateChip); promote one `components/Chip.tsx`
(pressable pill, `aria-pressed`, the shared 18%/12% tint) for countChip +
chipButton; convert `ResultPill` to Badge tones (win→take-soft text tone
already at review.module.css:44-46, mark glyph kept as children) and delete
ResultPill.tsx. Files: components/Badge.tsx, badge.module.css, Chip.tsx (new),
slate.module.css, compare.module.css, intelligence.module.css,
odds.module.css, review.module.css, features/review/ResultPill.tsx,
ReviewPage.tsx, RunReviewPage.tsx, SlateView.tsx, ComparePage.tsx,
ParlayIntelligenceView.tsx, SavedOddsView.tsx, DecisionDetail.tsx.

### DS-06 · P2 · Button bypasses; no href/download path
Evidence: §1.8 Button — `.exportLink` clone (analytics.module.css:55-69),
`deleteBtn` ghost override at weight 550 (intelligence.module.css:239-245),
dialog `.close` (dialog.module.css:49-57), rail `.menuButton`
(ui.module.css:137-152), 9 raw buttons.
Fix: add `href` (+ `download`) support to `ButtonLink` reusing `.button`
styles and delete `.exportLink`; add `variant="quiet"` (ghost + `--border` +
`--muted`, the deleteBtn look) to Button and delete `button.deleteBtn`;
route dialog close through Button (needs ref forwarding — Button.tsx:13
spreads props but does not forward `ref`); leave TabBar tabs, decision rows,
and ticket legs as documented row-button exceptions (they are list rows, not
actions), and nav sign-out as a nav exception. Files: components/Button.tsx,
button.module.css, dialog.module.css, DetailDialog.tsx, analytics.module.css,
AnalyticsPage.tsx, SportAnalyticsPage.tsx, intelligence.module.css,
ParlayIntelligenceView.tsx.

### DS-07 · P2 · Four table styles, no shared base
Evidence: §1.8 Tables. Analytics/review header cells inherit 16px body text
(analytics.module.css:50, review.module.css:49) while slate/compare style
`th` at 12–13px; cell padding is 8px / 8px / 6px 8px / 5px 10px 5px 0.
Fix: `components/table.module.css` base `.table` (100% width, collapse,
th/td padding 8px, `th` faint 12px/650, `--fs-label` body), modifiers
`--compact` (6px 8px, compare), `--ruled` (border-top glass-edge rows, slate
altTable), `--cards` (the review <1024px transform, kept feature-side);
migrate the four tables. Files: components/table.module.css (new),
analytics.module.css, review.module.css, compare.module.css,
slate.module.css, AnalyticsPage.tsx, SportAnalyticsPage.tsx,
RunReviewPage.tsx, ComparePage.tsx, DecisionDetail.tsx.

### DS-08 · P2 · Radius one-offs around two tokens
Evidence: §1.5 — `999px` ×18 untokenised, `12px` ×7, `10px` ×6, raw `8px` ×4,
`16px` ×2 (dialog.module.css:20, slate.module.css:164 chooser), sheet
`18px 18px 0 0` (dialog.module.css:67), `6px` tooltip (odds.module.css:51).
Fix: add `--radius-pill:999px`, `--radius-md:12px`, `--radius-lg:16px`;
replace raw `8px` with `var(--radius-control)`; keep `50%` literals for true
circles and the sheet radius as a dialog-local literal. Files: tokens.css,
badge.module.css, skeleton.module.css, tab-bar.module.css,
data-notice.module.css, odds.module.css, dialog.module.css, ui.module.css,
slate.module.css, settings.module.css, intelligence.module.css.

### DS-09 · P1 · Motion durations disagree between CSS and TS; half are dead
Evidence: §1.6 — CSS `--dur-hover:180ms` vs TS `MOTION.hover:120`;
`--dur-enter:240ms` vs `MOTION.enter:220`; TS `marker:180` vs marker CSS
`--dur-fast` 160ms (tab-bar.module.css:125); `MOTION.hover/marker/drawer/
scene/filter` and CSS `--dur-exit/--dur-scene/--ease-in` all 0 uses; raw
280ms chipIn, 1.1s pulse, 700ms/6s title, 1800ms copy timer.
Fix: CSS tokens win (ui-polish-plan.md:51 band is 160–240ms): set
`MOTION.enter:240`, delete `hover/marker/drawer/scene/filter` from MOTION
(keep `press:80, exit:160, stagger:20, staggerCap:8` as JS-only, with a
comment naming tokens.css as the CSS source); delete CSS `--dur-exit`,
`--dur-scene`, `--ease-in`; tokenise raw `280ms→--dur-chip:280ms`? No —
fold chipIn/bandIn onto `--dur-enter` (240ms) and pulse/title remain named
exceptions with comments. Files: web/src/motion/animate.ts,
web/src/styles/tokens.css, tab-bar.module.css, slate.module.css,
skeleton.module.css, ui.module.css, CopyButton.tsx (name the 1800ms).

### DS-10 · P2 · No type scale; headings and weights drift
Evidence: §1.3 — 16 sizes/124 declarations, duplicated 32px page titles
(ui.module.css:488 vs slate.module.css:42), 18px vs 20px section heads,
weights 700/600/550/400 as one-off exceptions around dominant 650.
Fix: add `--fs-caption:12px`, `--fs-label:13px`, `--fs-body:14px`,
`--fs-md:16px`, `--fs-lg:20px`, `--fs-xl:32px`, `--fw:650`; map 15px→`--fs-md`,
18px→`--fs-lg`, 22/26/28px→`--fs-xl`/`--fs-lg` per context, 700/600/550→
`var(--fw)` (compare `.diff` keeps its distinction via underline,
compare.module.css:124-130); extract `.pageTitle` into components and delete
slate's copy. Files: tokens.css, ui.module.css, slate.module.css,
state-view.module.css, tickets.module.css, settings.module.css,
intelligence.module.css, compare.module.css, analytics.module.css,
SlateView.tsx.

### DS-11 · P2 · Sheen JS writes dead custom properties every pointermove
Evidence: sheen.ts:32-33 sets `--px/--py` (0 CSS reads, §1.1); `--sheen` is
reset to 0 in tokens.css:178,292,314 but never read; `--scroll` never used.
Only `--ex/--ey` (tokens.css:199) and `--rim` (tokens.css:255,264) are read.
Fix: delete `--px/--py` writes and the `--sheen`/`--scroll` tokens/resets;
keep `--ex/--ey/--rim` and document `--rim-fade` (26px default, 6px crest
override crest.module.css:10) as an intentional local exception. Files:
web/src/motion/sheen.ts, web/src/styles/tokens.css,
web/src/features/slate/crest.module.css.

### DS-12 · P2 · Sport accents live in TS, invisible to CSS tokens
Evidence: sport-accent.ts:4-11 (football `#d98b5f`, soccer `#4fbf86`, hockey
`#78bfff` = `--ice`, basketball `#f0924f`, baseball `#f07a7a`, f1 `#c9d2dd`);
consumed only via inline styles (SlateView.tsx:327,341, AnalyticsPage.tsx:203,
SportAnalyticsPage.tsx:152) and the `--sport-accent` var (TabBar.tsx:100 →
tab-bar.module.css:113,133). `PANEL` (sport-accent.ts:13) duplicates `--panel`
and is not imported by app code. The contrast floor is already pinned by
sport-accent.test.ts (sport-accent.ts:3 comment).
Fix (no value changes): mirror the six hexes as `--sport-football` etc. in
tokens.css with a keep-in-sync comment both ways, add a parity assertion to
sport-accent.test.ts, delete `PANEL`, and let CSS-side consumers
(tab-bar.module.css) reference the tokens instead of the injected var where
practical. Files: web/src/features/sport-accent.ts,
web/src/styles/tokens.css, web/src/features/sport-accent.test.ts,
components/tab-bar.module.css.

### DS-13 · P3 · Dark-only is total and undocumented; forced-colors partial
Evidence: `color-scheme: dark` (tokens.css:2) is the only scheme; zero
`prefers-color-scheme` hits in web/src. User axes exist for transparency,
density, motion (tokens.css:71-84; DisplaySettings.tsx) but not color.
`forced-colors` covered in only 3 files (ui.module.css:107-110,
analytics.module.css:94-97, review.module.css:124-126); glass/dialog/badge/
tab surfaces have no forced-colors rules.
Fix: record dark-only as a decision (comment at tokens.css:2 + one line in
docs/web-app.md Display section) — ui-polish-plan.md:45 already fixes the
night desk, so this is documentation, not a light theme. Add one
`@media (forced-colors: active)` block in tokens.css giving
`[data-pane]/[data-glass]` a `CanvasText` border and Badge tones a
`ButtonFace` background/`ButtonText` ink, then delete the per-file blocks
that duplicate it. Files: tokens.css, docs/web-app.md, ui.module.css,
analytics.module.css, review.module.css.

### DS-14 · P2 · Breakpoint near-misses (699/720/721/729/730) split the tablet band
Evidence: §1.7. Dialog goes sheet at ≤699px (dialog.module.css:59) while
features stack at 720 (skeleton.module.css:52, compare.module.css:174,
intelligence.module.css:389, runs.module.css:207), 721 (runs.module.css:115),
729/730 (tab-bar.module.css:93,97; intelligence.module.css:357;
odds.module.css:61; slate.module.css:607).
Fix: standardise feature stacking on `max-width:720px` and the shell on
`max-width:799px`; move dialog sheet breakpoint 699→720, runs 721→720,
729/730→720; keep review 1024 (table transform, review.module.css:87),
slate container 640 (container axis, slate.module.css:633), and height
queries as documented exceptions. Files: dialog.module.css,
runs.module.css, tab-bar.module.css, intelligence.module.css,
odds.module.css, slate.module.css.

### DS-15 · P3 · Reduced-motion/Pause incantation copied 79 times
Evidence: §1.6 counts. Every animated component repeats
`:root[data-motion='reduced'] … , :root[data-paused='on'] … ,
@media (prefers-reduced-motion: reduce) :root:not([data-motion='full']) …`
(button.module.css:55-64, tab-bar.module.css:77-86,162-176, slate.module.css:183-190, ui.module.css:76-81,528-542, skeleton.module.css:56-73).
Fix: pilot CSS nesting in button/tab-bar to co-locate each component's
reduced rules (no new syntax elsewhere yet), and add the three-selector
pattern as a documented snippet in tokens.css header comments for future
components; do not attempt a global `*` kill-switch (would suppress JS-driven
`fadeRise`, which already checks `paused`/resolved in animate.ts:35-62).
Files: tokens.css (comment), button.module.css, tab-bar.module.css,
skeleton.module.css, ui.module.css, slate.module.css.

### DS-16 · P3 · Copied glass literals and a wrong fallback hex in features
Evidence: intelligence `.load:hover` glow copies tokens.css:256 verbatim
(intelligence.module.css:64-67); slate countChip fallback `#7ce3c8` is not
the mint it guards (slate.module.css:107,111; `--accent` is `#72e6ba`,
tokens.css:12) — compare's twin correctly omits the fallback
(compare.module.css:114); sticky frost values duplicated at ui.module.css:402
vs tokens.css:343; dialog fills untokenised (dialog.module.css:22,25).
Fix: delete `.load:hover` (the ghost Button already gets the rim/lift via
`data-glass`, tokens.css:224-271); drop the `#7ce3c8` fallback; move sticky
values behind the tokens.css `[data-sticky]` rule (bannerRun keeps only its
`top` offset, ui.module.css:398-406); add `--dialog-fill`/`--scrim` tokens
(§3). Files: intelligence.module.css, slate.module.css, ui.module.css,
dialog.module.css, tokens.css.

### DS-17 · P3 · Decision colors reused as book/state/outcome colors (values kept)
Evidence: intelligence book chips borrow decision hues — FanDuel `--ice`,
DraftKings `--take`, Hard Rock `--lean`, BetMGM `--call`
(intelligence.module.css:90-93,117-120,330-337); slip states reuse
take/ice/lean/call (:96-99,122-124); compare partition agreed=`--take`,
disagreed=`--lean` (compare.module.css:39-40); review win=`--take`,
loss=`--call` (review.module.css:44-45); slate probability bar
supported=`--take`, contradicted=`--call`, unsupported=`--pass`
(slate.module.css:530-532). All values match ui-polish-plan.md:45 — this is a
semantics flag, not a color change (per brief: flag, don't relitigate).
Fix: name the reuse — add `--book-fanduel:var(--ice)` etc. and
`--win:var(--take)`/`--loss:var(--call)` aliases in tokens.css with comments,
so a future reader can tell book identity from decision verdict. Files:
tokens.css, intelligence.module.css, review.module.css, compare.module.css,
slate.module.css.

### DS-18 · P2 · Critical-banner and card primitives fragmented; one dead class
Evidence: three critical banners (§1.8): data-notice.module.css:1-7,
ui.module.css:587-593 (`.critical`, no TSX consumer found), slate
`.status` slate.module.css:253-261 (1 use, SlateView.tsx:302). Card
surfaces: see DS-03. `analytics .muted` means opacity 0.72
(analytics.module.css:45) while `review .muted` means `--muted` color
(review.module.css:3) — same class name, different meaning.
Fix: delete ui `.critical`; route slate `.status` through DataNotice
(critical prop) or a StateView `kind="error"` inset; rename analytics
`.muted`→`.empty` at its one consumer (AnalyticsPage.tsx card class).
Files: ui.module.css, slate.module.css, SlateView.tsx, analytics.module.css,
AnalyticsPage.tsx, components/DataNotice.tsx.

---

## 3. Proposed consolidated token set

Small on purpose: one literal per value, aliases only where semantics differ.
All values below are copied from current code (token or literal site cited);
nothing new is invented. Rendered colors do not change except DS-01's
6/10/14px steps when they are adopted as tokens (they already render at those
sizes).

### Keep (name unchanged, value unchanged)
Colors: `--bg #0b0f14`, `--rail #10161d`, `--panel #151d26`, `--raised #1c2733`,
`--border #2a3745`, `--border-strong #3e5164`, `--text #f3f7fa`,
`--muted #a7b5c5`, `--faint #93a5ba`, `--accent #72e6ba`, `--accent-ink #082218`,
`--ice #78bfff`, `--lean #f3c66c`, `--call #f28f91` (all tokens.css:3-18).
Glass: `--glass-fill rgba(18,26,36,0.62)`, `--glass-sunken rgba(8,12,18,0.55)`,
`--glass-edge rgba(243,247,250,0.16)`, `--glass-edge-top rgba(243,247,250,0.42)`,
`--glass-shadow 0 10px 28px rgba(0,0,0,0.35)`,
`--glass-shadow-lift 0 16px 36px rgba(0,0,0,0.48)`,
`--glass-blur blur(18px) saturate(1.35)` (tokens.css:49-55).
Type: `--sans`, `--mono` (tokens.css:22-23). Radius: `--radius-control:8px`,
`--radius-panel:14px` (tokens.css:41-42). Motion: `--ease-out`,
`--dur-press:80ms`, `--dur-fast:160ms`, `--dur-hover:180ms`,
`--dur-base:200ms`, `--dur-enter:240ms`, `--dur-filter:150ms`
(tokens.css:24-33). Rows: `--row-pad-y`, `--row-pad-x`, `--row-min-h`
(tokens.css:43-45, incl. compact overrides :80-84). Room: `--room-mint/ice/
floor/base` (tokens.css:65-68). Runtime: `--ex`, `--ey`, `--rim`, `--rim-fade`
(JS-written, sheen.ts:34-36; tokens.css:177,199).

### Alias (semantic name → single literal; replaces duplicate hexes, DS-02/DS-17)
`--take: var(--accent)` · `--focus: var(--accent)` · `--danger: var(--call)` ·
`--pass: var(--muted)` · `--win: var(--take)` · `--loss: var(--call)` ·
`--book-fanduel: var(--ice)` · `--book-draftkings: var(--take)` ·
`--book-hardrock: var(--lean)` · `--book-betmgm: var(--call)`.

### Add (values lifted from current literals)
Inks: `--lean-ink:#2a2108` (badge.module.css:19), `--call-ink:#2a0d0e`
(badge.module.css:27). Dialog: `--dialog-fill:rgba(13,19,27,0.94)`,
`--scrim:rgba(5,8,12,0.62)` (dialog.module.css:22,25). Sticky/frost:
`--sticky-fill:rgba(6,10,15,0.88)`, `--frost-fill:rgba(6,10,15,0.86)`
(tokens.css:343,352). Type: `--fs-caption:12px`, `--fs-label:13px`,
`--fs-body:14px`, `--fs-md:16px`, `--fs-lg:20px`, `--fs-xl:32px`, `--fw:650`
(from §1.3 counts). Space: `--space-06:6px`, `--space-10:10px`,
`--space-14:14px`, `--touch-min:44px` (from §1.4 counts; existing
`--space-1…6` kept and finally adopted, DS-01). Radius: `--radius-pill:999px`,
`--radius-md:12px`, `--radius-lg:16px` (from §1.5). Sport (DS-12):
`--sport-football:#d98b5f`, `--sport-soccer:#4fbf86`, `--sport-hockey:#78bfff`,
`--sport-basketball:#f0924f`, `--sport-baseball:#f07a7a`, `--sport-f1:#c9d2dd`.

### Delete
`--shadow`, `--line`, `--sunken` (→`--glass-sunken`), `--raise`, `--accent-2`,
`--display`, `--ease-in` (CSS; TS `EASE_IN` stays for fadeOut, animate.ts:4,59),
`--dur-exit`, `--dur-scene`, `--space-7`, `--px`, `--py`, `--sheen`, `--scroll`.
16 deleted, 26 literal tokens added (§3 "Add"), 6 new semantic aliases
(`--win/--loss/--book-*`) → 66 − 16 + 32 = 82 names. The win is not the name
count: 8 duplicate literals (the three `#72e6ba` tokens, two `#f28f91`, two
`#a7b5c5`, `--shadow`≡`--glass-shadow`, `--line`≡`--glass-edge`,
`--sunken`≈`--glass-sunken`, `--dur-exit`≡`--dur-fast`) collapse to one
definition each, and the 26 added tokens name values that already render as
raw literals today (font sizes, 6/10/14px spacing, 999px radius, sport hexes,
dialog fills). (If a smaller headline number is wanted, drop the four
`--book-*` aliases and keep the intelligence literals as documented
exceptions.)

---

## 4. Component consolidation list

Promote = move into `components/` as the single implementation. Delete =
remove after migrating call sites (counts are non-test refs).

| # | Action | From → To | Files | Sites |
|---|---|---|---|---|
| C-1 | **Delete** `SegmentedControl` wrapper; call `TabBar variant="segment"` directly | components/SegmentedControl.tsx:14 → TabBar.tsx | SlateView.tsx:345, AnalyticsPage.tsx:191, SportAnalyticsPage.tsx:192, DisplaySettings.tsx:92,105,122 | 6 uses |
| C-2 | **Delete** `EmptyState` wrapper; use `StateView kind="empty"` | components/EmptyState.tsx → StateView.tsx | ReviewPage.tsx:155,184 | 2 uses |
| C-3 | **Merge** `Retry` into StateView as its error preset (`onRetry` prop renders ghost "Try again") | components/Retry.tsx → StateView.tsx | ComparePage.tsx:278,279,310, RunHistory.tsx:196 | 4 uses |
| C-4 | **Simplify** `Skeleton`: one composition (`scene?` + `rows` count) for slate/list/form; keep `compare` branch | components/Skeleton.tsx:21-43, skeleton.module.css | App.tsx:26,40,52-63, SlateRoute.tsx, AnalyticsPage.tsx:124, SportAnalyticsPage.tsx:113, ReviewPage.tsx, ComparePage.tsx | — |
| C-5 | **Promote** `Field` (label+control, `data-glass="sunken"`) — DS-04 | 6 `.field` blocks → components/Field.tsx (new) | ui.module.css, analytics/review/runs/compare/slate/intelligence modules + consumers in DS-04 | ~40 label sites |
| C-6 | **Promote** `Chip` (pressable pill) — DS-05 | slate `.countChip` + compare `.chipButton` → components/Chip.tsx (new) | slate.module.css:90-112, compare.module.css:98-118, SlateView.tsx:592, ComparePage.tsx:368 | 2 |
| C-7 | **Merge** `ResultPill` → `Badge` (mark glyph as children) | features/review/ResultPill.tsx → components/Badge.tsx | ReviewPage.tsx:160, RunReviewPage.tsx:236,263,264 | 4 |
| C-8 | **Merge** static pills → `Badge size="sm"` | slate `.bookChip/.provChip`, intelligence `.bookChip/.stateChip`, odds `.key`, review `.pill` CSS | slate/intelligence/odds/review modules + DecisionDetail.tsx, ParlayIntelligenceView.tsx, SavedOddsView.tsx | — |
| C-9 | **Keep + restyle** `ResultsSwitch` as segmented-nav variant of TabBar chrome (link semantics retained; active = glass marker, not solid accent) | features/results/results.module.css:1-24, ResultsSwitch.tsx → tab-bar.module.css segment tokens | AnalyticsPage.tsx:86,145, SportAnalyticsPage.tsx:139, ReviewPage.tsx:129, RunReviewPage.tsx:185 | 5 |
| C-10 | **Keep as pattern** `DetailDialog` as the only dialog; `OutcomeDialog` already wraps it — forbid new dialog CSS | components/DetailDialog.tsx, dialog.module.css; features/review/OutcomeDialog.tsx:62 | any future dialog | — |
| C-11 | **Promote** `DataTable` base styles (DS-07) | 4 table styles → components/table.module.css (new) | analytics/review/compare/slate modules | 4 tables |
| C-12 | **Merge** critical banners → `DataNotice` (DS-18); delete dead ui `.critical` | ui.module.css:587, slate.module.css:253 → components/DataNotice.tsx | SlateView.tsx:302,314 | 2 |
| C-13 | **Promote** page title → components (`.pageTitle` + underline animation, ui.module.css:483-547); delete slate `.title` copy | styles/ui.module.css → components/PageTitle.tsx (new) | SlateView.tsx and all `pageTitle` consumers | many |
| C-14 | **Document exceptions, don't merge**: TabBar tabs (tab primitive), decision rows (DecisionList.tsx:159), ticket pick/leg buttons (tickets.module.css:20-56), rail menu/sign-out/orb (AppShell.tsx:204,265, RailWidget.tsx:35) | — | — | 9 raw buttons stay, named in Button.tsx header comment |

Already consolidated (leave alone): `CopyButton` wraps Button
(CopyButton.tsx:32); `Meter` is the single threshold-meter implementation
(meters.tsx); `OutcomeDialog` wraps `DetailDialog`; `SegmentedControl`
already delegates to `TabBar` (C-1 just removes the middleman).

---

## 5. What is *not* a finding

- Decision colors and badge inks: correct hexes, passing contrast on solid
  grounds (§2 header). `--pass`/`--neutral` sharing one Badge rule
  (badge.module.css:20-26) is fine.
- `art/palette.ts` / `SportArt.tsx` illustration colors are an art palette,
  not UI tokens; only the five exact duplicates of token hexes are noted
  (§1.2), and merging emblem art is out of scope.
- `app/rail-orb.ts` rainbow cycle is an intentional touch interaction
  (docs/web-app.md:85), not token drift.
- The dialog's solid fill (dialog.module.css:22) is deliberate per
  ui-polish-plan.md:41; DS-16 only tokenises it.
- Density/transparency/motion user preferences (tokens.css:71-84,
  DisplaySettings.tsx) are coherent axes; DS-13 asks only that dark-only
  color be documented like they are.
