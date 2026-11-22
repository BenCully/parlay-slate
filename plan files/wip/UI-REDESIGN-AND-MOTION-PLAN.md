# Parlay Slate: UI redesign, motion, and Three.js plan

Prepared November 22, 2026 (America/Chicago). Planning only; implementation has not started.

Expanded at the user's request to strengthen visual impact and explicitly recommend subagents for implementation and independent critique. This document is an implementation handoff; updating it does not authorize this planning task to change the application.

## 1. Brief for the implementation agent

Rebuild the browser experience into a sharp, energetic sports analysis dashboard. Make a substantial visual change: compact readable results, clear navigation, deliberate typography, and distinctive interactive 3D. Add considerably more animation to interactions and state changes across the app. The user supplied a screenshot of the current gold/glass UI as evidence of what needs improvement, not as a design to reproduce.

This plan is grounded in the current working tree at `be5f88e`, including uncommitted UI changes. Read `AGENTS.md` before implementing. The existing [React migration plan](REACT-WEB-APP-MIGRATION-PLAN.md) documents the application architecture; this document specifies the new browser presentation. Keep the local API, engine, and CLI architecture.

Implement all core phases below. A recolor, additional gradients, or more particles alone does not satisfy the brief. The first milestone is a convincing static dashboard; the finished result must also include the motion system and both primary Three.js experiences.

**Use subagents when implementing this plan.** The user explicitly requested that recommendation. Follow the ownership, integration, and independent review workflow in section 8.1. Keep one lead responsible for art direction and the complete experience. Parallel output still has to look and behave like one product.

**Keep a durable work log and visually inspect the finished application.** Follow section 8.2 throughout implementation and complete the final browser review in section 9.1 after integrating the last changes. Neither passing tests nor a subagent saying “done” substitutes for these requirements.

### Working-tree care

At inspection, these tracked files already had edits: `changelog.md`, `package.json`, `package-lock.json`, `web/src/app/App.tsx`, `web/src/features/SlateView.tsx`, `web/src/styles/tokens.css`, `web/src/styles/ui.module.css`, and `web/vitest.config.ts`. These scene files were untracked: `web/src/app/Stage.tsx`, `web/src/app/stage-scene.ts`, and `web/src/app/stage-scene.test.ts`.

Inspect the current diff again before changing anything. Treat those changes as someone else's work. Evolve the current implementation deliberately; preserve useful behavior and tests. Do not reset, overwrite from HEAD, commit, or push as part of this task unless the user asks. The status above is an observation, not a permanent inventory.

## 2. Findings from the code and screenshot

| Location | Observed problem | Required response |
| --- | --- | --- |
| `web/src/styles/ui.module.css`: shared `.rail, .card, .panel, .banner, .header, .dialog, .chip, .tab, .navLink, .filters, .note, .ghost` rule | Nearly everything receives the same translucent gradient, bright inset rim, shadow, and backdrop blur. Large `::before` highlights wash out entire panels. | Replace the universal material with distinct opaque surfaces and subtle borders. Reserve decorative lighting for the 3D showcase. |
| `tokens.css` and heading rules | Gold, cream, serif headings, large radii, and glossy pills dominate. `h1` reaches `4.2rem`, emphasizing the model name above the actual results. | Establish a compact sans-serif type hierarchy, neutral surfaces, restrained sport accents, and aligned numbers. |
| `SlateView.tsx` | Counts, every warning, three rows of pill tabs, and a large filter surface all precede the results. Every decision is a tall full-width card. | Consolidate metadata and notices; give sport, league, and view navigation different treatments; use compact desktop rows and mobile cards. |
| `App.tsx`: `RunPage` | Every opened run renders “Waiting for progress” and Cancel, even for stored/finished runs. SSE attaches based on the `run_` prefix rather than active status. | Render a status-aware run panel. Historical runs must never look like a worker is still running. |
| `App.tsx`: `Shell` | The entire routed subtree has `key={location.pathname}` for an entry animation. | Use a presentation-level transition that preserves query/form/session behavior; don't remount whole pages just to animate. |
| Existing CSS animations | There are already looping title gradients, button sheen, logo floating, and mounting animations. Cards use up to `11 × 45ms` delay before a `600ms` animation. Tabs move sideways on hover. | Increase coverage of useful interaction motion. Remove repetitive decorative loops and long entry queues. Search and navigation must feel immediate. |
| `Stage.tsx` / `stage-scene.ts` | A fixed background contains a grid, dust, gem, ring, cursor ribbons, and sparks. It has no route/sport/ticket context. The ribbons can collapse into a small distracting object near the content. The ticker is hard-coded sample odds. | Replace the random background spectacle with bounded sport and ticket scenes. Remove sample prices from production decoration. |
| `stage-scene.ts` | Three.js is imported eagerly. Renderer construction is unguarded. Motion preference is read once; the animation loop ignores hidden tabs and uses fixed frame increments. It allocates a raycaster on pointer moves and clones vectors per frame. | Lazy-load 3D, handle unavailable WebGL, centralize scheduling and motion preferences, use delta time, and reuse temporary objects. Preserve resource cleanup. |
| `format.test.tsx`, `stage-scene.test.ts`, `web/e2e/browse.spec.ts` | Useful large-board and camera checks exist, but browser E2E covers only basic browsing and a narrow form viewport. | Extend verification to actual redesigned flows, lifecycle, accessibility, fallback rendering, and screenshots. |

The screenshot demonstrates the hierarchy and surface problems. Its physical pixel dimensions do not establish browser CSS dimensions or zoom; measure viewport sizes during implementation.

## 3. Visual direction: a modern sports desk

Use a near-black neutral workspace, crisp raised panels, cool off-white text, a mint primary action, and controlled sport-colored highlights. Give the product an arena/broadcast character through strong alignment, compact labels, animated selection markers, and one well-composed 3D showcase. Remove the gold luxury/glass aesthetic from the core interface.

### Art direction: the arena after dark

Make the app feel like a polished sports broadcast desk at night: graphite equipment, crisp score graphics, a dramatically lit piece of sporting equipment, and fast, controlled transitions. The core contrast is a precise, quiet data area beside a more expressive sculptural scene. A generic dark admin template with a small floating ball does not meet this direction.

Build these visual signatures into the first polished slice:

1. **A recognizable top composition.** Group the selected sport/league title, run metadata, and compact counts into one designed summary area. Give the adjacent 3D object a clear silhouette and strong rim lighting. Use the scene's diagonal ground markings to create depth while keeping all reading surfaces flat and opaque.
2. **Sport identity in the artwork.** Use a cropped court/field diagram, one oversized sport index or outline word within the artwork, and a restrained accent line. Decorative lettering is local to the illustration and hidden from assistive technology. It must never resemble a score, prediction, or measured statistic.
3. **A distinctive navigation system.** Give sport selectors compact pictograms, clear names, a solid selected state, and one animated shared indicator. Make league selection quieter. Give Games/Props/Tickets a precise segmented treatment so all three levels are distinguishable at a glance.
4. **Results that read like a score desk.** Align prices and actions, use tabular numerals, introduce subtle row dividers, and maintain a strong selection/matchup column. A small directional icon and accent rule can identify the selected row; raising and glowing every card cannot.
5. **A detail view with a deliberate reveal.** Carry the selected row's title and action into a structured drawer header; then reveal the explanation and quote information. Let the selected-row marker visually connect the list to the detail panel. Keep long evidence text calm and readable.
6. **A finished mobile identity.** Preserve a small sport illustration/crop, bold current-sport label, and compact summary strip. Mobile should feel composed for the smaller canvas rather than like a desktop rail stacked above the page.

Use visual intensity in a hierarchy: the sport artwork is the main expressive element; the selected sport/view is next; the primary action and relevant decision labels follow. Ordinary metadata and panel boundaries stay quiet. Do not apply glow, grain, gradients, motion, and blur to the same element stack. A subtle gradient inside the arena artwork is appropriate; a gradient across every form field is not.

The implementation agent may refine composition, color proportions, and material finishes after rendering. Record those decisions so all subagents use the same direction. Preserve the readability and domain constraints while allowing enough art direction to make the result memorable.

### Starting design tokens

These are implementation starting values; verify contrast in the rendered app and adjust as needed.

| Token group | Starting values / usage |
| --- | --- |
| Surfaces | Background `#0B0F14`; rail `#10161D`; panel `#151D26`; raised/detail `#1C2733` |
| Borders | Neutral `#2A3745`; use a clearer border for interactive hover/focus states |
| Text | Primary `#F3F7FA`; secondary `#A7B5C5`; muted `#8191A5` |
| Accent | Mint `#72E6BA`, dark accent text `#082218`; decorative ice blue `#78BFFF` |
| Decisions | Take mint; Lean amber `#F3C66C`; Pass neutral; No call coral `#F28F91`. Always include a text label. |
| Typography | Existing local sans-serif stack or system sans. Body 14–16px; labels 12–13px; page heading 28–36px; section heading 18–22px. Tabular numerals for prices, counts, times, and confidence. |
| Spacing | 4/8/12/16/24/32/48px scale. Content padding 24–32px desktop, 16px mobile. |
| Shape | Panels 12–16px; controls 8–10px; badges may be pills. No universal pill navigation. |
| Elevation | Thin borders and small shadows; strongest elevation belongs to the detail dialog/drawer. No blur across every result row. |

Keep one consistent primary action style. Sport accents belong to the selection marker and scene; changing sports must not recolor semantic Take/Lean/Pass states. Use simple inline SVG icons with consistent stroke weight, always paired with readable labels where needed. External font, icon, and model downloads are not prerequisites.

### Desktop composition

```text
┌──────────────────┬───────────────────────────────────────────────────────┐
│ Parlay Slate     │ Slate / saved run                 [New analysis]     │
│                  │ Model · source · saved time · status                  │
│ Slate            ├────────────────────────────────────┬──────────────────┤
│ Runs             │ Take 12  Lean 8  Pass 24  Tickets 3 │ Sport showcase   │
│ Compare          │ Provenance / quote age / notices   │ bounded 3D       │
│ Saved odds       ├────────────────────────────────────┴──────────────────┤
│                  │ Football  Soccer  Hockey  Basketball  Baseball  F1  │
│                  │ League selector     Games | Props | Tickets         │
│ Settings         │ [Search team / player] [Action] [Reset]  44 shown    │
│ Motion controls  ├───────────────────────────────────────────────────────┤
│                  │ Matchup / selection   Market   Price   Action   [›] │
│                  │ Compact readable rows, details on demand             │
└──────────────────┴───────────────────────────────────────────────────────┘
```

The numbers above are layout examples only. Render counts from the existing DTO; show unknown values explicitly. At 1440×900 CSS pixels, a representative saved slate should show the header, navigation, filters, and at least five compact decisions without scrolling. Fit the showcase beside the summary, approximately 360–440px wide and 200–240px high when space permits; use 280–340px width on narrower desktops. Give the sporting object roughly 60–75% of the scene height so it reads as intentional artwork. Do not add another giant hero above the results. Density targets are fixture-based checks, never permission to shrink touch targets or hide warnings.

At wide viewports, constrain the workspace to roughly 1600px within the main area. Align rows into meaningful columns rather than stretching sparse text across the screen. At widths below 1200px, reduce the showcase; below 900px, use a compact collapsed/static illustration so it does not push decisions down the page.

On phones, use a compact brand/header and accessible primary navigation, a sport picker with visible current selection, a league select, a Games/Props/Tickets segmented control, and stacked decision cards. Avoid a single scrolling rail containing the brand and all links. At 375×812, put the first result within the initial viewport for the normal saved-slate fixture. Warnings and large text may require additional height; preserve their visibility and usability.

### Early visual proof before scaling the patterns

Build one complete desktop and phone slate with realistic data, one open decision detail, and one finished sport vignette. Capture the same views with motion paused and with the 3D fallback active. Get an independent subagent critique before copying the components across the app. This is an internal quality gate; it does not require an extra user approval step.

The reviewer should be able to identify the sport, selected league/view, primary action, and first result immediately. The frozen scene must look like finished artwork, and the fallback must preserve the composition. Fix weak hierarchy, indistinct materials, tiny artwork, or excessive empty space at this point rather than after all six sports are complete.

## 4. Screen-by-screen changes

### Slate and saved run (`/`, `/runs/:runId`)

- Lead with “Slate” and the current sport/league context. Model, odds source, day, and save time become supporting metadata. Keep the current timezone preference and distinguish saved time from quote age.
- Render summary statistics as a compact strip. Keep run-wide counts labeled as run-wide; calculate displayed-result counts separately from the selected board. Legacy counts stay “Not recorded,” never zero-filled or parsed from text.
- Consolidate routine provenance/source notices into a visible summary with an expandable “Data notes” area. Keep failed/partial/cancelled state and critical data warnings visible outside the disclosure. Preserve the complete warning text in the disclosure.
- Desktop: labeled decision columns for selection/matchup, kickoff, market/line, price/book, and action. Use stable row IDs. Preserve raw legacy cell text and clearly mark legacy records; do not infer numeric fields from it.
- Mobile: primary selection and action on the first line, kickoff/market next, price/book next. Long teams and player names wrap without covering actions.
- Give the detail view a structured header, decision explanation, quote/source details, and evidence/confidence fields. A desktop side drawer and mobile bottom sheet are suitable; implement with a native modal dialog, focus restoration, Escape, and internal scrolling. One selected detail dialog is preferable to mounting hundreds of dialogs.
- Keep verification confidence labeled as confidence in the verdict. Display market implied probability separately. Missing fields remain unknown.
- Tickets use readable leg lists and price/product explanations. Put the 3D ticket explorer beside the selected ticket on desktop; keep an equivalent DOM representation at every width.
- Ticket view gets its own count/search behavior. The current filter form counts `rows`, which are empty for Tickets; do not show a misleading “0 shown” above existing tickets. Either hide irrelevant decision filters or deliberately implement ticket filtering.
- Fix the search form's Enter behavior so it does not trigger a document navigation. Maintain URL-backed filters, direct links, and Back/Forward. Reset an invalid league selection when changing sports, and ensure the URL reflects the actual selected fallback.

### Run progress and New run (`/runs/:runId`, `/runs/new`)

- Derive active/terminal presentation from the run status and bootstrap data. Only `starting`, `running`, and `cancelling` get a live work panel; stored/succeeded/partial/failed/cancelled/interrupted runs receive the corresponding saved state. Close SSE on terminal events and avoid reconnecting finished runs. Handle the initial status loading state without briefly showing Cancel on history.
- Consume the existing `ProgressDto` fields (`stage`, `message`, `sport`, `league`, `completed`, `total`, `revision`, `terminal`) rather than reducing the event to one string. Use a small animated progress track and current-stage label. Only display a percentage when completed/total describe a known, labeled scope; otherwise use an indeterminate track. Never simulate progress toward 100% with a timer.
- Surface new checkpoints through query invalidation using `revision`; finished boards should become visible while work continues. Coalesce rapid updates. Show reconnection state separately from worker state and keep completed results usable.
- Disable cancellation while the request is pending or the run is cancelling; show request errors inline. Collapse a completed live panel into a compact terminal summary. Avoid duplicate “active run” banners on the active run's own page.
- New run: a clear two-column form on desktop, one column on mobile, grouped into scope/date and analysis/source options. Include a concise pre-submit summary and one Start analysis button. Animate conditional date/replay options without losing input values or focus. Preserve idempotency, busy handling, validation, and explicit submission.

### Runs, Compare, Saved odds, Settings

- **Runs:** compact history rows with model, day, status, source, and Open. Distinguish immutable history from aliases with secondary text. Animate row appearance once; keep corrupt-file states readable. Expose existing pagination if touching history navigation; do not silently omit entries beyond the first API page.
- **Compare:** paired run selectors followed by aligned left/right selections and line/action differences. Preserve incomparable, different-evidence, ambiguous, and missing-side states. Animate only the changed comparison region. Keep an unavailable agreement rate unknown. Replace the current silent `slice(0, 80)` with explicit pagination or “Show more” if restructuring the comparison list.
- **Saved odds:** a compact date/source list with sport coverage and Replay action. Opening Replay only populates the form. Preserve replay/F1 caveats where relevant.
- **Settings:** grouped display preferences and expandable diagnostic details. Add motion and 3D preferences here, with a quick access control in the shell. Keep environment variable names in setup diagnostics and never expose values.
- Across all routes, use consistent loading skeletons, informative empty states, retry affordances for failed reads, and clear disconnected/corrupt states. Skeletons should match the eventual layout and avoid height jumps.

## 5. Motion specification

Use CSS transitions/keyframes for simple states and the browser Web Animations API for interruptible entry/exit or layout transitions. Keep Three.js for actual 3D. No animation dependency is required; use the existing React/TypeScript/CSS modules stack. Centralize tokens and a small motion preference controller so components do not invent different timings.

| Interaction | Animation | Duration / behavior |
| --- | --- | --- |
| Primary navigation | Active marker translates; content fades and rises 6–8px | 180–240ms; preserve shell and page state |
| Sport selection | Marker slides, board content crossfades, showcase changes object | Marker 160–200ms; scene 350–450ms; data appears immediately |
| League and view selection | Segmented indicator moves; dependent content enters | 160–220ms; maintain keyboard focus |
| Buttons and clickable rows | Border/tint feedback, button press compression | Hover 100–140ms; press 70–100ms; no sideways row jump |
| Initial decision list | Short fade/rise for first 6–8 visible rows | 180–220ms with 20ms stagger, total under 400ms |
| Search/action filtering | Short removal/reflow of changed rows | 120–180ms; cancel obsolete work during typing; no full-list stagger |
| Detail dialog/drawer | Backdrop fade plus drawer slide / mobile sheet rise | Enter 220–280ms; exit 140–180ms; cancel cleanly on rapid close/reopen |
| Run stage / checkpoint | Track and stage marker transition; updated result briefly highlights | 200–300ms; no invented counts or probabilities |
| Conditional form section | Fade and short expansion/collapse | 160–200ms; preserve focus and values |
| Copy ticket | “Copied” check/label on success, visible failure on rejection | 140ms feedback; reset after ~1.8s; announce politely |
| Data notes disclosure | Chevron rotation and short reveal | 140–180ms; handle long content without clipping |
| Compare selection changes | Old data dims while fetching; new differences fade in | 180–220ms; clearly indicate pending data |
| Empty/loading to populated | Skeleton/content crossfade | 120–180ms; preserve layout |

Use an ease-out curve such as `cubic-bezier(.22, 1, .36, 1)` for entries; use a faster ease-in for exits. Keep hover feedback subtler than selection or content changes. Avoid animating expensive blur/filter/shadow values and large numbers of layout properties. Restrict layout measurement/reflow animations to small affected sets.

Animate numeric changes only for known measured counts, and keep the actual accessible value immediately correct. Never count up confidence, implied probability, agreement, or ticket product through intermediate invented values. No perpetual shimmer on primary buttons, floating logo, or gradient-cycling text. The extra energy should come from responsive interactions and the 3D experiences.

### Signature animation sequences

Implement these as coordinated sequences using the timing vocabulary above. They are acceptance examples, not permission to block data behind animation.

| Sequence | Choreography | Review condition |
| --- | --- | --- |
| First arrival on a saved slate | Render headings, controls, and readable data immediately. Over roughly 350ms, settle the navigation marker and first visible rows; after lazy loading, bring the sport object into its lit resting pose over roughly 450ms. | The page feels composed from the first frame. No blank splash screen, no forced replay on every refetch, no waiting for Three.js. |
| Football → Soccer → Basketball | Commit the selection immediately. Indicator moves in 180ms; old object eases out while the new one turns into view over 350–450ms. Field markings and accent details crossfade together. Results use a much shorter fade. | A single coherent transition, with stable header geometry. Rapid selection interrupts the previous sequence and lands on the last chosen sport. |
| Decision → explanation | Selected row gets immediate tint/marker feedback. The detail panel enters in about 240ms; its content settles with a very small 30–40ms secondary stagger. Closing reverses the panel without moving the list. | Focus enters the dialog correctly and returns to the same trigger. A fast open/close/open sequence cannot strand the backdrop or hide content. |
| Select ticket → inspect leg | The saved leg nodes move into their stable positions over 300–400ms and connection lines draw once. Selecting a DOM leg accents the corresponding node over 120–160ms; selection can reverse without replaying the whole scene. | The relationship is legible, pointer/keyboard state agrees, and node position/size does not imply an unrecorded risk measure. |
| Run checkpoint → saved result | A real event updates the stage marker. A newly available board receives a brief edge highlight. On actual terminal status, the live panel resolves into a compact summary. | There is visible progress feedback without fabricated stages, fake completion percentages, or victory effects. |

Full-motion mode should feel lively across these flows. Reduced mode preserves selection feedback and hierarchy with static composition and short fades. Motion must not become so restrained that the redesign is visibly identical with Full and Reduced selected.

### Motion preferences

- Default to the OS `prefers-reduced-motion` value; listen for changes during a session. Add a persisted “System / Reduced / Full” setting, with Reduced always available.
- Preference precedence: System follows the current OS value; an explicit Reduced/Full selection overrides System. The separate 3D-off switch always prevents renderer initialization and scene animation. Pause stops automatic scene motion even in Full; direct optional interaction remains available if 3D is enabled. After the interaction ends, the scene stays paused. Neither 3D-on nor unpausing may override Reduced mode's ban on spatial animation.
- Reduced mode uses immediate or brief opacity changes, no spatial page/drawer movement, no parallax or auto-rotating 3D, and no animated skeleton shimmer. Set `scroll-behavior: auto`; the current blanket CSS animation rule does not stop JavaScript motion or smooth scrolling.
- Provide a separate persisted “3D visuals” switch. With 3D off, the full interface remains available and illustration space is stable. Keep animation preference state separate from server and terminal settings.
- Any automatically moving scene lasting over five seconds needs a usable Pause control; default full-motion scenes can instead settle after their short initial animation and wake on interaction. Pause and Reduce must affect JavaScript animation, not just CSS.

## 6. Three.js experiences

Deliver two deliberate experiences rather than expanding the current full-screen cursor trail. Use the already installed raw `three` package; a move to React Three Fiber or a new rendering stack is unnecessary for this scope.

### A. Sport showcase — core requirement

Create a bounded mini-arena beside the slate summary. The selected sport determines the object: football above field markings, soccer ball above a pitch, puck and rink circle, basketball and court arc, baseball with seams/diamond, or a stylized Formula 1 wheel with a track ribbon. Build a consistent stylized family from procedural geometry and small local textures if needed. Use enough geometry for a clean silhouette; a faceted look should be a deliberate style choice, not an unfinished placeholder. Avoid remote GLTF dependencies and placeholder wireframe gems as the final art.

Use the following art briefs. Accent colors belong to decorative artwork; semantic decision colors remain fixed.

| Sport | Geometry and material identity | Ground / lighting | Optional play interaction |
| --- | --- | --- | --- |
| Football | Tapered brown leather body, visible cream laces and seam. The shape must read as a football rather than a scaled sphere. | Cropped yard markers, graphite platform, warm key light with mint rim. | A short end-over-end toss and one soft landing, then rest. |
| Soccer | Off-white ball with convincing dark panel layout. Keep the panel design aligned to the sphere; avoid a random checkerboard texture. | Pitch center-circle arc, deep green ground accent, cool white key light. | Small controlled kick/roll with the spin tied to the travel, then settle. |
| Hockey | Black puck with beveled edge and a readable top/side material difference. A narrow highlight must separate it from the dark background. | Cropped rink lines on a frosted-looking plinth, ice-blue rim. | Puck slides through a short arc and stops. No endless skid loop. |
| Basketball | Rich orange ball, recessed-looking dark channels, restrained pebble texture. Seams remain visible when frozen. | Partial key/three-point court geometry and a warm spotlight. | One bounce with physically plausible compression kept very subtle. |
| Baseball | Off-white sphere, two curved red stitch paths, clean silhouette. Use local procedural texture or economical repeated stitch geometry. | A corner of the diamond, chalk-like markings, soft neutral key and mint edge. | A slow short pitch/spin into the resting pose. |
| Formula 1 | Broad tire, visible sidewall, metallic hub and distinct rim details. Give rubber and metal different roughness. | Track ribbon and clipped curb stripes, graphite with a coral accent. | Brief wheel spin that decelerates naturally; track light follows once. |

Use one fixed three-quarter camera language and consistent apparent object scale across the family. Favor a soft key, modest fill, and controlled edge light so the dark side of each object remains readable. Add a contact shadow that anchors the object; an object floating without a ground relationship is not finished. Match the SVG/CSS fallback's camera angle, palette, and silhouette to the scene.

- Use a dark matte plinth, one controlled key light, a subtle rim light, soft fake ground shadow, and plenty of empty space. Keep the object large enough to recognize. Compose an actual vignette; do not scatter generic objects behind text.
- Sport switching crossfades/scales the outgoing/incoming object in the same scene. Keep camera and lighting stable. Only update the object when the sport changes, not on every query refresh or search keypress.
- Fine pointer movement tilts the object/camera within a small range. Pointer leave eases to rest. Drag or an explicit Rotate button offers optional inspection; touch must preserve page scrolling outside the bounded gesture area. Keyboard controls must offer equivalent optional rotation and reset.
- A deliberate “Play intro” action can trigger a brief ball bounce, puck slide, or wheel spin. Keep it repeatable and brief; no wagering action or navigation depends on the scene.
- On phones, use a static sport illustration in the summary by default and offer an optional expandable 3D preview. The preview is an enhancement, not required navigation.

### B. Ticket constellation — core requirement

In Tickets, visualize the selected structured ticket as two or three leg nodes connected over an arena-like base. Selecting a DOM leg highlights its node; selecting a node selects/focuses the corresponding DOM leg description. Pointer drag rotates the small composition. Include a Reset view control.

Compose the nodes as substantial rounded tiles or medallions on a shallow tilted track, with a quiet central ticket mark and thin connecting paths. Use consistent material and lighting with the sport scenes. Keep selected-leg numbering in the DOM and match it visually to the scene. Avoid an unexplained cluster of glowing spheres: the viewer should recognize a ticket with identifiable parts.

Tickets can use a more expressive split layout than the dense Games/Props view. Allow roughly 420–520px of scene width beside the DOM leg details on a wide desktop, with a clear optional Inspect/Expand action. Resize the existing host or switch its layout; do not create a second always-running renderer. On small screens, retain the DOM leg list and offer the scene in an optional expandable area.

- Animate nodes connecting once on ticket selection, then settle. Match the actual saved legs and stable ticket ID. Use neutral relationship lines; connections represent ticket membership only, never independence, causal relationships, or calibrated risk.
- Keep labels, prices, books, kickoff times, assumptions, and product caveats in DOM content. The canvas is not the only place information appears. Keyboard users operate the same DOM leg controls; node selection must not be pointer-only.
- Tickets with no recorded legs and legacy summaries get an illustrative ticket sculpture plus stored text, not fabricated leg nodes. Zero-ticket results get a calm empty illustration, never a forced suggestion to change the decision gates.
- No reward/confetti effect for “Take,” high confidence, or a large product. If using a tiny one-shot accent for Copy, trigger it only on successful clipboard completion and respect motion preferences.

### Optional follow-up, after the core passes

A faint ambient arena light treatment can connect the showcase to the shell. A compact 3D run-stage orbital indicator can supplement real progress events. Neither is required if it competes with readability or performance. Do not spend the core implementation on particle counts, a global cursor follower, heavy bloom, or full-screen camera movement.

### Renderer and lifecycle requirements

- Lazy-load the scene runtime after the readable shell has rendered and only when the host is visible and enabled. Avoid the current eager `App → Stage → three` import path. Use a size-stable CSS/SVG placeholder during import and on failure.
- Share one renderer and scheduling implementation. Prefer one active canvas: sport showcase on Games/Props; ticket explorer in its place on Tickets. Inactive scene hosts must not keep separate loops alive. Do not mount a canvas per decision or leg.
- Guard renderer creation and scene initialization. WebGL unavailable, context loss, initialization rejection, and lazy import failure must leave the rest of the React UI usable. On recoverable context restoration, rebuild safely; otherwise show the static illustration.
- Use `ResizeObserver` for host sizing. Clamp device pixel ratio initially to 1.5 on desktop and 1 on mobile/low quality. Reset dimensions correctly when expanding the mobile preview or switching views.
- Use delta time with a capped elapsed step after pause/resume. Pause when `document.hidden`, offscreen, disabled, or manually paused. In Reduced mode render on demand after state/resize changes and stop continuous loops.
- Bound frame rate to about 30fps when idle, up to 60fps during direct interaction. A short intro should settle and stop rendering when no visual state changes. Avoid React state updates inside the render loop.
- Reuse vectors/raycasters and typed arrays; avoid per-frame allocation. Use modest procedural meshes, pooled effects, and no postprocessing initially. Starting budget: under 40 draw calls and 60k triangles in the active scene; profile before increasing.
- Dispose geometries, materials, textures, observers, listeners, pointer captures, and scheduled frames. Handle React StrictMode setup/cleanup/setup without leaks or duplicate canvases. Existing scene disposal is a useful starting point.
- Use a deterministic seed and explicit motion freeze for visual regression tests. Keep camera/pointer coordinate checks if their helpers survive the redesign. If replacing the camera, replace their assertions with the new intended frame rather than deleting useful coverage.
- Decorative canvas is hidden from assistive technology. Interactive ticket canvas gets an appropriate description and equivalent DOM controls; do not place focusable controls under an `aria-hidden` ancestor. Scope pointer listeners to scene hosts.

## 7. Suggested implementation boundaries

Split the current large route file as part of the redesign, without changing the API contract just to fit visuals. Paths below are proposed new modules, not files that already exist.

```text
web/src/app/App.tsx                       route composition
web/src/app/AppShell.tsx                  rail/mobile navigation and shell status
web/src/app/motion-preferences.tsx        OS + persisted preferences and pause state
web/src/components/                       Button, Badge, SegmentedControl,
                                         DataNotice, EmptyState, Skeleton,
                                         DetailDialog, CopyButton
web/src/features/slate/                   SlateHeader, SlateNavigation,
                                         DecisionList, DecisionDetail, TicketPanel
web/src/features/runs/                    RunHistory, RunProgress, NewRunForm
web/src/features/compare/                 CompareView
web/src/features/odds/                    SavedOddsView
web/src/features/settings/                DisplaySettings
web/src/three/SceneHost.tsx                lazy runtime, fallback and lifecycle
web/src/three/runtime.ts                  renderer, scheduler, resize and quality
web/src/three/sports.ts                   procedural sport objects
web/src/three/tickets.ts                  saved-leg visualization
web/src/styles/tokens.css                 color, type, spacing and motion tokens
web/src/styles/ui.module.css              shell/shared primitives during migration
```

Keep `features/format.ts` as presentation helpers unless a justified move improves cohesion. Keep data fetching, mutation idempotency, CSRF handling, query keys, and domain meaning intact. Use component-local CSS modules as the stylesheet grows; do not substitute a new global CSS mega-file. Preserve existing public component imports until their callers/tests are migrated.

## 8. Ordered work packages

Keep these rows current using Todo / In progress / Needs verification / Done / Blocked / Partial. Record owners, changed files, actual checks, and evidence in the work log specified in section 8.2. Do not mark visual work Done from a successful typecheck alone.

| ID | Package | Dependency | Completion evidence | Status |
| --- | --- | --- | --- | --- |
| U01 | Capture baseline; inspect diff and routes; seed legacy and structured offline fixtures | None | Before screenshots, fixture matrix, baseline checks noted | Todo |
| U02 | Replace design tokens and universal glass styling; build shell and reusable controls | U01 | Static desktop/mobile screenshots show readable hierarchy and distinctive component roles | Todo |
| U03 | Recompose slate header, notices, navigation, filters, decision rows, responsive detail view | U02 | 44-game / 480-prop fixtures work; first-screen density targets met; URL and keyboard flows work | Todo |
| U04 | Fix progress/terminal presentation, live checkpoint refresh, and New run layout | U02 | Fake active, disconnect, cancellation, terminal, and historical cases verified | Todo |
| U05 | Add motion tokens/preferences and implement the complete interaction table | U02 shared contracts; coordinate with U03/U04 | Start reusable motion work early; finish with browser evidence of entries, exits, filtering, selection and Reduced mode | Todo |
| U06 | Replace background Stage with resilient lazy SceneHost and sport showcase | U02 token/host contracts; integrate with U03/U05 | Prototype one finished scene early in parallel; complete six sports, interactions, fallback, pause, resize and StrictMode verification | Todo |
| U07 | Build ticket DOM panel and interactive Three.js constellation | U03, U06 | Two-/three-leg, legacy, missing-data and zero-ticket fixtures; keyboard and pointer agree | Todo |
| U08 | Bring Runs, Compare, Saved odds, Settings to the same standard | U02, U05 | Every route visually reviewed; long history/compare results remain reachable | Todo |
| U09 | Responsive, accessibility, motion and performance pass; docs and changelog | U03–U08 | Required checks pass and final screenshots/performance observations are recorded | Todo |

Do not stop after U02 or U06. The requested outcome is a complete application cleanup with richer animation and more fun Three.js interactions. Optional follow-up effects are separate from these core packages.

### 8.1. Recommended subagent team and execution workflow

Use one coordinator and up to three active subagents, subject to the implementing environment's capacity. Rotate roles as work completes rather than trying to run every specialist simultaneously. If subagents are unavailable, record that limitation and apply the same separate design, implementation, and critique passes sequentially. Do not claim independent review if the implementation author also performed the only review.

| Role | Responsibilities and file ownership | Required handoff |
| --- | --- | --- |
| Lead / integrator | Own `App.tsx`, route wiring, token integration, shared preference/interface definitions, shared CSS arbitration, dependency/lockfile changes, docs and changelog. Preserve data/mutation semantics and integrate all work. | One coherent app, recorded integration decisions, full check results, visual evidence, and resolved review findings. |
| Product UI specialist | Own explicitly assigned shell, slate, result/detail components and their local CSS modules. Once the slate pattern is established, extend or delegate supporting routes. | Polished reference slate at desktop/phone sizes, required empty/error/legacy states, keyboard checks, and component handoff notes. |
| Three.js specialist | Own `web/src/three/**`, six sport sculptures, scene runtime, ticket scene, local fallbacks, and scene-specific tests. Coordinate DTO/state inputs without rewriting app fetching. | Recognizable frozen frames of six sports, a ticket interaction demo, static fallbacks, and lifecycle/performance observations. |
| Motion / interaction specialist | Own the agreed reusable motion implementation and specifically assigned animation modules. Integrate shared preferences with CSS, Web Animations, and scene inputs. | Completed interaction coverage table, Full/Reduced comparisons, rapid-interaction checks, and interruption/cleanup behavior. |
| Independent visual QA reviewer | Read-only review of actual integrated browser output; rotate into a freed worker slot. Must not be the sole author of the screens being judged. | Prioritized findings with route, viewport, evidence, visible problem, suggested correction, and recheck result. |

Only one agent writes a given file at a time. Even when paths are shared on disk, define explicit allowlists before editing. The lead owns shared files unless ownership is deliberately handed off. The UI specialist may propose token changes, but must request them from the current token owner. Do not let three workers independently redesign the same buttons, color system, or spacing scale.

#### Agree on integration contracts first

- One canonical palette, type scale, spacing scale, shape vocabulary, and semantic decision colors. Record any refinements to section 3.
- A single motion preference source. Specify resolved motion mode, automatic-motion pause state, 3D enabled state, and how consumers receive changes.
- `SceneHost` receives scene mode, selected sport, selected ticket data, selected leg identity, resolved motion/quality settings, and pause state. It reports readiness/failure and optional leg selection. Keep the exact TypeScript contract small and agreed before parallel implementation.
- React owns selected ticket and selected leg state; the DOM list and canvas consume the same state. Derive leg identities consistently without using a team name as a globally unique ID.
- One owner creates and disposes the renderer and scheduler. Switching Games/Props/Tickets changes the active scene/layout, not the number of live runtimes.
- Agree on host dimensions, skeleton/fallback geometry, dialog focus behavior, unknown-data labels, and which row/view transitions may animate.
- Agree on mock fixtures, test ports, and browser ownership. The lead owns the main integration server and full E2E run. Workers use focused tests or distinct ports; reviewers coordinate access to shared browser sessions.

#### Work in four waves

1. **Direction and proof.** Lead completes baseline/ownership setup and freezes the initial contracts. UI specialist builds the reference desktop/mobile slate and detail. Three.js specialist builds one finished sport scene in parallel. Motion specialist develops shared preferences and transition primitives. Before scaling these patterns, rotate in an independent reviewer for a first composition/scene critique.
2. **Parallel build.** UI specialist completes result/navigation/detail states. Three.js specialist completes all six sports, fallbacks, and ticket scene. Motion specialist applies choreography to assigned components. Lead handles run state, form integration, and supporting routes, or reassigns individual routes to an available worker with exclusive file ownership. Check integration after each meaningful handoff.
3. **Integrated critique and correction.** Reviewer inspects the complete app, ranks the five most damaging visual/interaction issues, and supplies concrete fixes. Lead assigns corrections to owners. Re-render the same routes/fixtures/viewports after the fixes; do not switch to more flattering evidence.
4. **Acceptance and handoff.** Reviewer rechecks findings, mobile layouts, rapid interactions, Reduced mode, and 3D fallbacks. Lead resolves domain/integration regressions, performs the required checks, updates docs/changelog, and assembles evidence. Optional extra effects come only after core gates pass.

Workers should run relevant focused checks while iterating and report exactly what they ran. The lead coordinates repository-required checks after integrated code changes, following `AGENTS.md`; parallel workers must not each spawn competing full E2E servers. Subagent completion messages are handoffs to inspect, not proof that the overall app is complete.

#### Subagent task template

Each delegated task must include:

- Objective and concrete acceptance states from this plan.
- Owned paths and shared paths the agent must not edit.
- Input/output contracts, dependencies, and the agreed visual direction.
- Required data cases, viewports, motion modes, and accessibility behavior.
- Allowed verification commands and any server/browser coordination constraints.
- Expected screenshots, recordings or observations, changed-file summary, and known limitations.

Use bounded assignments such as “Implement the sport scene family in `web/src/three/**` with the agreed `SceneHost` interface and six matching SVG fallbacks.” Avoid vague assignments such as “make the whole app look better.”

#### Ready-to-use independent review brief

> Review the integrated Parlay Slate implementation as an independent visual and interaction critic. Read the art direction and signature sequences in this plan. Inspect the actual running browser UI, not only its code. Review desktop and phone Slate, decision detail, Tickets, New run, active and finished run states, Runs, Compare, Saved odds, and Settings. Observe sport switching, filtering, detail open/close, and ticket leg selection in motion. Evaluate hierarchy, identity, typography, density, spacing, contrast, scene materials/lighting, motion coherence, responsiveness, keyboard access, and missing-data meaning. Report the five most damaging issues first. For each, include route/viewport/state, screenshot or precise observation, severity, proposed correction, and a clear recheck condition. Remain read-only unless explicitly assigned a correction. Reinspect fixes against the same evidence before closing findings.

Record findings in a small table in the implementation evidence log: ID, route/viewport/state, defect, owner, correction, evidence, status. The lead maintains that log to avoid concurrent tracker edits.

### 8.2. Mandatory work tracking and resumable handoff

When implementation begins, create `plan files/wip/UI-REDESIGN-IMPLEMENTATION-LOG.md` next to this plan. This planning update does not create or prefill an implementation log with work that has not happened. The plan's U01–U09 table is the high-level tracker; the log holds detailed evidence. The lead owns both documents and reconciles subagent reports into them.

Maintain these sections in the log:

1. **Current checkpoint:** overall status, active work packages and owners, next concrete actions, unresolved blockers, integration state, and the command/URL needed to resume browser verification. Include the observed branch/HEAD and identify uncommitted implementation work; do not imply HEAD alone identifies a dirty build.
2. **Work package ledger:** one row per U01–U09 package with status, owner, changed paths, concise behavior changes, actual checks/results, visual evidence links, and remaining work. Split large packages into stable subtasks such as U06.1 without losing the parent status.
3. **Subagent assignments:** assigned objective, owned files, dependencies, current status, returned findings, and whether the lead has integrated and verified the result. A returned task is not automatically an accepted result.
4. **Verification ledger:** command or browser flow, timestamp, fixture/mode, viewport where relevant, observed result, and evidence path. Use Passed / Failed / Not run; record pre-existing failures separately. Never mark a skipped or assumed check as Passed.
5. **Visual findings:** stable ID, severity, route/viewport/state, observed defect, assigned owner, fix, screenshot/recording path, and recheck result. A corrected finding stays open until its correction is visually rechecked.
6. **Chronological work notes:** brief timestamped entries for material changes, decisions, findings, integration handoffs, and verification. Record why a design/interface decision changed when it affects another agent.

Use this minimum ledger shape; fill it with actual work rather than copying acceptance criteria into the results column:

| Work ID | Status | Owner | Changes / paths | Checks and observed results | Visual evidence | Remaining work |
| --- | --- | --- | --- | --- | --- | --- |
| Uxx | Todo | Unassigned | — | Not run | Not captured | Describe the next action |

#### Update rules

- **Before starting a package:** set In progress and record its owner, scope, and file boundaries. Keep Todo work visible; do not silently drop a difficult item.
- **After a meaningful change, subagent handoff, or check:** update the ledger and checkpoint in the same working session. Capture failures and fixes as they occur, not only in the final answer.
- **After implementation but before proof:** use Needs verification. Mark Done only when the package's applicable functional and visual acceptance evidence is recorded. If a later fix invalidates evidence, reopen the affected package or finding.
- **When work cannot continue:** record Blocked with the exact dependency and next action. Use Partial when only part of a package is delivered. Do not relabel unfinished core requirements as optional to close the tracker.
- **Before ending a session or handing work off:** make the checkpoint accurate enough for a new agent to resume without repeating completed work. Include changed files, pending checks, unresolved findings, active worker ownership, and server/browser state where relevant.
- **On resume:** read `AGENTS.md`, this plan, the latest checkpoint, and the actual working diff. Reconcile the recorded state with disk before editing; retain prior work and evidence. Do not reset the tracker or rerun successful checks without a new change or unresolved concern that warrants it.

Keep the log concise and factual. Do not record secrets or raw environment values. Use repository-relative links to curated screenshots and recordings so the final handoff remains usable across sessions.

## 9. Verification and acceptance

### Offline setup and fixture matrix

Use `scripts/e2e-server.ts`, the existing fake engine, and temporary fixture directories for browser work. The current E2E server seeds only a minimal legacy row; expand the isolated fixtures for realistic visual coverage. Never start a paid run or overwrite the user's saved slate to populate screenshots. Do not read or print `.env` values.

Cover: structured 44-game / 480-prop boards (existing component-test scale); a long soccer team name; all six sports and relevant league navigation; long comments; legacy and mixed provenance; missing confidence/quote/source fields; two-/three-leg tickets; no tickets; no filter matches; no saved run; corrupt save; partial/failed/cancelled/interrupted/stored runs; API disconnected; active SSE/checkpoint/reconnect; history/compare exceeding the current displayed limits.

### Functional and accessibility checks

- Opening routes, selecting sports/leagues/views, filtering, comparing, replay-form preparation, and 3D interactions perform no run-start POST. Explicit Start analysis creates one admitted fake run; animation and rerenders do not resubmit it.
- Existing eligibility gates, source order, sport/league definitions, F1 behavior, and one-leg-per-game ticket rules remain intact. Do not parse legacy text into structured probabilities. Market product is not calibrated hit probability; decimal product is not a sportsbook parlay price.
- Direct URLs, refresh, Back/Forward, and form state behave correctly. Enter in Search does not reload. Rapid tab/filter changes cancel stale animations without blank content or focus loss.
- Tabs implement the actual tab keyboard pattern (roving focus, Arrow keys, Home/End, tab/panel associations) or use simpler native controls where appropriate. Primary navigation exposes the current route. Add a skip link.
- Detail open/close, Escape, focus trap/restoration, mobile scroll, clipboard success/failure, and all scene controls work by keyboard. Results and status remain accessible with 3D disabled.
- Text contrast meets 4.5:1 for normal text; large text and meaningful control boundaries meet appropriate 3:1 requirements. Verify focus, selected, hover, disabled, and error states against actual opaque surfaces. Do not rely on color alone.
- At 320, 375, 768, 1024, 1440, and 1920 CSS-pixel widths, and at 200% browser zoom, there is no document-level horizontal overflow or unreachable control. Local scrolling regions must be deliberate and labeled. Use practical touch targets of at least 44×44px.
- System preference changes, Reduced mode, Pause, 3D off, hidden tab, offscreen canvas, unavailable WebGL, and lost context all behave correctly. No console exceptions or duplicate StrictMode loops/listeners.

### Visual and performance evidence

- Save deterministic before/after screenshots of the slate, detail view, New run, active/finished run, ticket explorer, Compare, history, saved odds, and settings. Include desktop and phone for the main flows. Store curated final images under `docs/screenshots/web-redesign/` and keep bulk Playwright output ignored.
- Inspect actual browser output; component tests and build success cannot establish visual quality. Check the static layout with animation paused first, then watch transitions in motion. Record a short demo or timestamped manual observations for the animation acceptance items.
- On a documented desktop browser/device, aim for 55–60fps during showcase interaction and filter/control responses within 100ms on the 480-row fixture. On a documented mobile/throttled profile, aim for stable 30fps in the optional preview. Treat these as targets to measure, not claims inferred from source code.
- Confirm no 3D-caused layout shift, no repeating scene work while hidden/paused, no second live renderer after route/view changes, and no progressive resource growth over repeated mount/unmount cycles. Verify with browser instrumentation or a bounded lifecycle test.
- Inspect the production build: Three.js must be in a deferred chunk, and the readable app must render without waiting for it. Record asset sizes and the measured device/profile alongside any performance claims. Reduce scene quality before sacrificing input responsiveness.

### Visual quality gates and two critique rounds

Passing tests establishes correctness, not visual impact. Require evidence at each gate:

| Gate | What must be visible | Evidence / decision |
| --- | --- | --- |
| A: Static composition | Clear sports identity, one dominant focal area, strong type hierarchy, aligned results, purposeful use of space, and a composed phone layout. | Independent review of 1440×900 and 375×812 Slate/detail frames before the pattern spreads. No unexplained large blank panels or universal glossy surfaces. |
| B: Finished scene | One sport looks like authored artwork: recognizable silhouette, material detail, lighting, contact shadow, and a matching fallback. | Frozen frame at the actual showcase dimensions. Iterate on this scene before producing the other five. All six ultimately pass the same bar. |
| C: Integrated motion | Sport handoff, detail inspection, and ticket assembly are visibly delivered with related timing and clean interruptions. | Short recordings or specific timestamped browser observations, including fast repeated input and Full/Reduced comparison. Correct content and focus are preserved. |
| D: Whole-app polish | Slate, history, forms, Compare, Tickets, and Settings share one visual language while using appropriate layouts. No leftover old glass components or default-looking outliers. | Independent review of the integrated app; major findings corrected and rechecked against the same routes/viewports. |

**Round one: static composition.** Inspect Slate, detail, Tickets, and Compare at desktop and phone widths with motion frozen. Rank and fix the five issues with the most visual impact: hierarchy, density, typography, spacing, contrast, alignment, or scene composition. This round may happen incrementally as each screen becomes available, but cannot be replaced by source inspection.

**Round two: motion and integration.** Review recordings or live interactions for sport switching, rapid filtering, detail open/close, ticket selection, and progress events from the fake engine. Check coordination, interruption, mobile gesture behavior, perceived response time, and visual consistency. Fix actionable findings and repeat the affected flow. At least one independent reviewer must inspect the final integrated result.

Do not close a gate with “looks good” or a numeric beauty score alone. State the visible reasons it passes. A reviewer should be able to recognize all six sports without reading their labels, identify selected controls without hovering, and read the first decision without opening its detail. Remaining minor limitations must be documented; unresolved major visual defects mean more implementation work remains. These are internal quality checks, not a promise of perfection or an added user approval ceremony.

### Required commands after implementation

Run from the repository root, using the Node version required by `AGENTS.md`:

```bash
npm test
npm run typecheck
npm run test:api
npm run test:web
npm run test:e2e
npm run build:web
```

Add meaningful browser/component coverage for terminal-run presentation, selection/URL state, modal focus, motion preference propagation, clipboard feedback, ticket leg selection, and WebGL failure/lifecycle behavior. Avoid snapshotting implementation details or testing every CSS value. Use deterministic screenshot assertions only for a small representative set. Establish baseline failures before attributing them to the redesign.

Update `docs/web-app.md` with new controls and preferences. Add a UTC-stamped `changelog.md` entry when implementation lands, following `AGENTS.md`; this planning-only document does not need a changelog entry.

### 9.1. Mandatory final browser visual review

After all core changes and subagent integrations, perform a fresh visual review of the final application. Earlier reference screenshots and unit/E2E assertions do not satisfy this final step. Use the current integrated app with isolated fixtures/fake engine, and record the launch command, URL, data fixture, browser, viewport, and review time in the implementation log.

1. **Open every primary route:** Slate, Runs, New run, a historical run, an active run, Compare, Saved odds, and Settings. Inspect each at 1440×900 and 375×812 CSS pixels. Scroll through long pages and open their important disclosures/dialogs; reviewing only the top of a page is insufficient.
2. **Capture and actually inspect screenshots:** save final desktop/mobile images under `docs/screenshots/web-redesign/` with descriptive filenames. View the image pixels through the browser or an image-viewing tool. Merely generating PNGs, checking DOM assertions, or reading CSS does not count as looking at the UI.
3. **Watch the key interactions:** switch through all six sports, change leagues and views, type/clear filters, open and close decision detail, select a ticket/leg, use Copy, and watch fake-engine progress reach a terminal state. Check motion timing, clipping, unintended jumps, stale content, and rapid repeated input. A still image cannot prove animation quality.
4. **Check alternate presentation states:** inspect Reduced motion, 3D off/fallback, missing/legacy data, no results/no tickets, and disconnected/error states. Recheck keyboard focus and mobile gestures. Verify small-width/zoom cases from the functional checklist, especially overflow and reachable controls.
5. **Run an independent final critique:** have the visual-review subagent inspect this integrated result and record actionable defects in the log. If independent review tools are unavailable, document that limitation and perform the visual review directly; do not report it as independent.
6. **Fix and recheck:** correct major visible problems, recapture the affected screenshots, and replay the affected interactions. If a correction changes a shared component, recheck its affected routes. Retain finding IDs and mark them resolved only after viewing the corrected result. Run checks appropriate to any final code corrections.
7. **Close the evidence trail:** record the final review outcome, reviewer, screenshot/recording links, remaining minor limitations, and final U01–U09 statuses. Final screenshots must reflect the latest affected code; do not present an earlier attractive capture as evidence for later unreviewed changes.

The final browser review is a completion requirement. If browser/image inspection cannot be performed, record the reason and leave U09 Partial or Blocked as appropriate. State clearly that visual verification remains incomplete; do not claim the interface is finished based solely on tests/build output.

## 10. Handoff completion criteria

The implementing agent's final handoff should name the redesigned flows, identify the two delivered 3D experiences, summarize motion and accessibility behavior, link the final screenshots, and give actual check results and any remaining limitations. All U01–U09 core work must be completed or explicitly accounted for. Do not describe the app as finished while large routes retain the old glass styling or while the Three.js implementation is only a decorative background.

Also report which subagent roles were used, who independently reviewed the integrated output, and the consequential corrections made after critique. Delegation is intended to improve the finished design, not simply increase the number of files written.

Link the implementation log and final desktop/mobile screenshots. State explicitly whether the final browser visual review passed, which flows were observed in motion, and whether any core package remains incomplete. The tracker, evidence log, and final response must agree.

### Short implementation instruction to accompany this plan

> Implement `plan files/wip/UI-REDESIGN-AND-MOTION-PLAN.md` fully. Read `AGENTS.md`, inspect the current working diff, preserve unrelated work, and use subagents with explicit file ownership. Create and continuously maintain `plan files/wip/UI-REDESIGN-IMPLEMENTATION-LOG.md`, keep the U01–U09 tracker current, and leave a resumable checkpoint before any handoff. Start with a polished desktop/mobile reference slate and one finished sport scene, then complete the remaining UI, motion, six-sport showcase, and ticket explorer. Follow the shared contracts and coordinated implementation waves. Use an independent subagent for browser-based visual critique, perform both critique/correction rounds, and recheck the actual screenshots and interactions. After the final integration, open the actual app, visually inspect every primary route on desktop and phone, watch the animations and 3D interactions, fix defects, and capture current final evidence. Preserve betting/data semantics and use offline fixtures/fake engine for validation. Complete the core work and required checks; link the work log and final visual evidence and report actual results and limitations. Do not mark visual work Done without inspecting the rendered result. Do not stop at a recolor, generic dashboard, or a few decorative particles. Do not commit or push unless asked.
