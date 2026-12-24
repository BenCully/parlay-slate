# Loading field plan

Status: **done** on `user-analytics` (2026-12-21). `FieldMark` replaced the grey pulse bars. Titles, filters, and the run-progress panel stay put. Pause and reduced motion freeze the dots. Risk gates stay put.
Branch: `user-analytics`. This is a look change only. Risk gates stay put.

One small point field replaces the grey pulse bars. It sits in the slot
that is actually waiting, waves, and fades out when the data is on screen.
It never covers the page.

## What is on screen now

`Skeleton` in `web/src/components/Skeleton.tsx` draws grey bars and pulses
their opacity from 0.55 to 1 over 1.1s (`skeleton.module.css`). Pause and
Reduced motion already stop that pulse. The same bars stand in for a slate,
a list, a form, and a compare card, so a sport chart and the Runs catalog
look like the same placeholder.

A few waits never use it:

- Analytics breakdown and calibration, and the sport-page calibration line,
  are plain sentences (`Loading breakdown.`, `Loading calibration.`).
- Load slip, Analyze, Start analysis, the auth submits, and the Review
  fetch buttons only change their label.
- Opening a saved intelligence slip has no loading mark. The chunk is lazy,
  then the page pops in.

Two waits replace the whole page when only one region is pending:

- Analytics, when the filter query is empty and still pending.
- The sport trend chart, which mounts a full list skeleton inside a section.

The slate skeleton was built to hold the board's shape so the page does not
jump (`SLATE-18`). Keep that rule for chrome: the title, filters, and
progress text stay put. Drop the grey bars.

## The mark

One component, `FieldMark`, about 168 by 64 pixels, never wider than the
column (`min(168px, 100%)`). It sits under the page title or inside the
region that is waiting. The rest of the page stays visible.

It is an SVG of 20 dots, 5 across and 4 down. CSS staggers `translateY` and
opacity so one crest travels through the cloud, and the whole group drifts
a few pixels. Color stays on the existing mint, and the crest picks up ice.
No second canvas and no Three.js scene. The Suspense fallback has to live
in the main bundle, and a WebGL loader would be a second scene beside the
one already on the rail.

2026 loading practice is local motion, one animation clock, and a cross-fade
when the real nodes arrive. Element-scoped view transitions are the handoff:
the mark and the incoming block share one transition name on that slot, so
the rail and the title do not animate. Dots move with `transform` and
`opacity` only. `@property` is not required for the wave.

Pause and Reduced motion (`data-motion`, `data-paused`, and
`prefers-reduced-motion`) freeze the dots in place. The screen-reader label
stays, the same sentence the skeleton already exposes. Forced colors draw
the dots in `CanvasText`.

When loading ends, the slot cross-fades for 180ms on the existing ease. The
dots fade and settle, and the real block fades in on top. Reduced motion
swaps in one frame. The mark is not in the visual freeze, because a mid-wave
screenshot would flicker. The freeze keeps shooting settled pages.

Button waits stay as label changes. A point cloud inside Analyze or Sign in
would fight the label. Auth pages stay as they are for the same reason.

## Every screen

| Screen | Wait | What the mark does |
|---|---|---|
| Slate `/` and `/runs/:id` | Bootstrap, or the saved board query | Title stays. The field sits in the board well. Rows fade in over it. |
| Slate, run still going | "Analysis is running" plus the progress panel, then the board skeleton | The progress panel stays. It is real status. The grey board under it becomes the field. |
| Parlay intelligence | Lazy chunk | The title is outside the suspense boundary. The field is the fallback. |
| Parlay intelligence | Reading a link, or Analyze | The button label stays the status. No field. The form stays on screen. |
| Parlay intelligence | Opening a saved slip | The field sits where the summary will land. The paste box stays. |
| Runs | History query | Title stays. The field is in the catalog well. Cards fade in. |
| New run | Bootstrap | The field is in the form well. |
| New run | Start analysis | Button label only, then the run-progress screen. |
| Compare | Lazy chunk, history query, or the comparison query | Filters stay. The field is only in the results well. |
| Compare | A refetch of a comparison already on screen | The results dim, as they do now. The field sits over that region and cross-fades. |
| Saved odds | Odds catalog query | Title stays. The field is in the catalog well. |
| Settings | Diagnostics only | Display and motion groups are already local and stay. The field replaces the form skeleton inside Diagnostics. |
| Account | Account query | The field is in the page well. Avatar, password, and MFA stay on the button label. |
| Analytics | Lazy chunk, overview, or the empty-filter query | The filter bar stays. The field is in the table well. The filter wait no longer swaps the whole page. |
| Analytics | Breakdown | The sentence "Loading breakdown." becomes a 48px field in that section. |
| Sport analytics | Sport query | The field is under the sport title. |
| Sport analytics | Trend chart | A field in the chart slot, not a second list skeleton. |
| Sport analytics | Calibration | The sentence becomes the same 48px field. |
| User analytics | Lazy chunk and the report query | Title stays. The field is in the report well. |
| Review | Lazy chunk | The field is the fallback. |
| Review | Runs query and lessons query | Each section has its own field. Re-import and Fetch pending stay on the button label. |
| Run review | Lazy chunk and the run query | The field is in the page well. |
| Run review | Postmortem chunk | The field is inside that panel only. |
| Run review | Fetch grades, critique, save note | Button label only. |
| Login, register, confirm, forgot, reset | Submit | No mark. The button label is the status. |
| Shell banner, rail, slate tab switches | A run already in progress, or an instant board switch | No mark. The banner is status. Tab switches are already instant. |

## When this starts

`FieldMark` replaces the bar DOM inside `Skeleton`, and the existing labels
stay so the current tests still find "Loading diagnostics." and the other
sentences. Call sites that today blank the page for a section wait get the
field in that section instead. The exit is one slot transition, covered by
a web test for the fade and for Pause freezing the dots. Risk gates do not
move. The visual freeze stays on settled pages.

Look with `npm run demo` or the Playwright server. Do not start a paid run
to judge the wave.
