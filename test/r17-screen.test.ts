import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comparisonPages } from '../ui/compare.js';
import { renderBoard, type SavedBoard, type SavedSlate, slatePages } from '../ui/screen.js';
import {
  cellWidth,
  type FilterUiState,
  headerText,
  initialFilterUiState,
  reduceFilterKey,
  type ScreenFilter,
  type ScreenPage,
  screenStatusLine,
  visibleText,
} from '../ui/table.js';

// R17 acceptance: realistically long, live-shaped rows (long team names, a
// full `Sat Nov 21, 6:00 PM` date cell, a `Dropped 0.62` decision, Take/Lean
// slips, long comments, and R24 ticket cells) at the common terminal widths.
// The contract is the ui/AGENTS.md layout rule: no rendered line wider than
// the content width, and no fragmented action columns in table mode.

const widths = [140, 120, 100, 80, 60, 40];

function widestLine(lines: string[]) {
  return Math.max(0, ...lines.map((line) => cellWidth(visibleText(line))));
}

function isTable(lines: string[]) {
  return lines.some((line) => line.includes('┌'));
}

/** The games/props table specifically (its bordered header row), as opposed
 *  to the separate ticket table lower on the same board. */
function isActionTable(lines: string[]) {
  return lines.some((line) => line.includes('│') && line.includes('Decision') && line.includes('Slip'));
}

function showsWhole(lines: string[], cell: string) {
  return lines.some((line) => line.includes(cell));
}

const commentA =
  'Price is -145 at FanDuel. 12-4-2, off a win, hosting the Portland Timbers (9-6-3, off a loss). No significant injuries on either report. Verify says the brief supports the win at 0.79, short of 0.80.';
const commentB =
  'Price is -250 at FanDuel. 18-6, off a win, hosting the Boston Celtics (17-7, off a win). No significant injuries on either report. Verify says the brief supports the win at 0.85, which clears 0.80. Eligible for a parlay.';

/** Games rows in the current dated shape: Team, Date, Price, Market,
 *  Decision, Slip, Comment — plus an R24 ticket table. */
const longGames: SavedBoard = {
  title: 'MLS and NBA — Nashville SC vs Inter Miami CF',
  groups: [
    [
      ['Nashville SC', 'Sat Nov 21, 6:00 PM', '-145', '59.2%', 'Lean 0.79', 'Lean Nashville -145', commentA],
      ['  Spread', 'Sat Nov 21, 6:00 PM', '-0.5', '-110', 'No call', 'Pass', 'No book posted a spread.'],
    ],
    [['Los Angeles Lakers', 'Sun Nov 22, 9:30 PM', '-250', '71.4%', 'Take 0.85', 'Take Lakers -250', commentB]],
    [
      [
        'Kansas City Chiefs',
        'Sun Nov 22, 1:00 PM',
        '-150',
        '60.0%',
        'Dropped 0.62',
        'Pass',
        'Rerank scored the brief at 0.62, under 0.60, so the game was never checked. Left out.',
      ],
    ],
  ],
  ticketGroups: [
    [
      [
        '53.6% market product',
        '1.87x product',
        'Nashville SC -145 @ FanDuel (Sat Nov 21, 4:00 PM) + Lakers -250 @ DraftKings (Sun Nov 22, 5:00 PM)',
        'Nashville SC and Lakers each cleared 0.80. The hit rate multiplies their market prices. It is not a separate forecast: clearing 0.80 is verification confidence, not a win probability. The market product multiplies vig-included prices. It is not a calibrated hit probability.',
      ],
    ],
  ],
  note: 'Prices checked at FanDuel and DraftKings before the first kickoff.',
};

const actionCells = [
  'Lean Nashville -145',
  'Take Lakers -250',
  'Lean 0.79',
  'Take 0.85',
  'Dropped 0.62',
  '-145',
  '-250',
];

test('R17 long games rows fit every width, and table mode never fragments action cells', () => {
  for (const width of widths) {
    const lines = renderBoard(longGames, width);
    assert.ok(widestLine(lines) <= width, `width ${width}: widest line ${widestLine(lines)}`);
    if (isActionTable(lines)) {
      for (const cell of actionCells) {
        assert.ok(showsWhole(lines, cell), `width ${width} table mode fragmenting ${JSON.stringify(cell)}`);
      }
    }
  }
  // Deterministic modes for this board: the semantic floors (Team 10, Date
  // 13, Decision 12, Slip 10, Comment 12, …) plus border chrome need 90
  // columns, so 80 and below stack the games, while 100+ keeps a complete
  // table. (The 4-column ticket table still fits at 80; that is separate.)
  assert.equal(isActionTable(renderBoard(longGames, 140)), true);
  assert.equal(isActionTable(renderBoard(longGames, 120)), true);
  assert.equal(isActionTable(renderBoard(longGames, 100)), true);
  for (const width of [100, 120, 140]) {
    const lines = renderBoard(longGames, width);
    for (const cell of actionCells) assert.ok(showsWhole(lines, cell), `width ${width} missing ${cell}`);
  }
  assert.equal(isActionTable(renderBoard(longGames, 80)), false);
  assert.equal(isActionTable(renderBoard(longGames, 60)), false);
  assert.equal(isActionTable(renderBoard(longGames, 40)), false);
  // The R24 ticket hit cell stays whole at wide widths.
  assert.ok(showsWhole(renderBoard(longGames, 140), '53.6% market product'));
});

test('R17 long props rows fit every width, complete or stacked', () => {
  const props: SavedBoard = {
    title: 'NFL props',
    groups: [
      [
        [
          'Kansas City Chiefs',
          'Sat Nov 21, 6:00 PM',
          'Patrick Mahomes',
          'Passing yards over 25.5 (-110)',
          'Take 0.85',
          'Take Mahomes over 25.5 passing yards',
          'Patrick Mahomes (QB) Passing yards over 25.5 (-110), at home vs the Buffalo Bills. Not listed Out, Doubtful, Questionable, or on IR. Last 5 games. Verify supports the over passing yards at 0.85, which clears 0.80. Line is at FanDuel.',
        ],
      ],
      [
        [
          'Los Angeles Lakers',
          'Sun Nov 22, 9:30 PM',
          'LeBron James',
          'Points over 24.5 (-115)',
          'Lean 0.70',
          'Lean James over 24.5 points',
          'LeBron James (SF) Points over 24.5 (-115), at home vs the Boston Celtics. Verify leans toward the over points at 0.70, short of 0.80.',
        ],
      ],
    ],
  };
  const saved: SavedSlate = {
    savedAt: '2026-11-21T06:00:00Z',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [{ label: 'Football', games: { title: 'NFL', groups: [] }, props }],
  };
  const propsPage = slatePages(saved)[0]?.children?.[1];
  assert.ok(propsPage?.render);
  const renderPropsPage = propsPage.render as (width: number, filter?: ScreenFilter) => string[];
  for (const width of widths) {
    const lines: string[] = renderPropsPage(width);
    assert.ok(widestLine(lines) <= width, `props width ${width}: widest ${widestLine(lines)}`);
    if (isTable(lines)) {
      assert.ok(showsWhole(lines, 'Take Mahomes over 25.5 passing yards'), `props width ${width} fragments Slip`);
      assert.ok(showsWhole(lines, 'Take 0.85'), `props width ${width} fragments Decision`);
    }
  }
  assert.equal(isTable(renderPropsPage(40)), false);
});

test('R17 the active MLS league tab stays visible at 40 and 60 columns', () => {
  const labels = ['Premier League', 'Champions League', 'La Liga', 'Serie A', 'Bundesliga', 'Ligue 1', 'MLS'];
  const shorts = ['EPL', 'UCL', 'La Liga', 'Serie A', 'Bund', 'Ligue 1', 'MLS'];
  const pages: ScreenPage[] = [
    {
      label: 'Soccer',
      short: 'Soc',
      children: labels.map((label, index) => ({
        label,
        short: shorts[index],
        children: [
          { label: 'Games', render: () => [''] },
          { label: 'Props', render: () => [''] },
        ],
      })),
    },
  ];
  for (const width of [40, 60]) {
    const lines = headerText(pages, width, [0, labels.length - 1, 0], 'jev', 'FanDuel');
    for (const line of lines) assert.ok(cellWidth(line) <= width, `header width ${width}: ${JSON.stringify(line)}`);
    assert.match(lines[1] ?? '', /\bMLS\b/, `active MLS tab clipped at ${width}`);
    assert.match(lines[0] ?? '', /Soccer|Soc/, `active sport clipped at ${width}`);
  }
  // The first league stays visible too when it is the active one.
  const first = headerText(pages, 40, [0, 0, 0], 'jev', 'FanDuel');
  assert.match(first[1] ?? '', /\bEPL\b/);
});

/** A small board for the filter semantics: one Take group (with a Pass
 *  spread row), one Lean group, one Pass group. */
const filterBoard: SavedBoard = {
  title: 'Filtered board',
  groups: [
    [
      ['Kansas City Chiefs', 'Sat Nov 21, 6:00 PM', '-150', '60.0%', 'Take 0.85', 'Take Chiefs -150', 'alpha note'],
      ['  Spread', 'Sat Nov 21, 6:00 PM', '-3.5', '-110', 'Pass 0.55', 'Pass', 'spread note'],
    ],
    [['Nashville SC', 'Sat Nov 21, 6:00 PM', '-145', '59.2%', 'Lean 0.79', 'Lean Nashville -145', 'beta note']],
    [['Los Angeles Lakers', 'Sun Nov 22, 9:30 PM', '-250', '71.4%', 'Pass 0.40', 'Pass', 'gamma note']],
  ],
};

function joined(board: SavedBoard, width: number, filter?: ScreenFilter) {
  return renderBoard(board, width, filter).join('\n');
}

test('R17 FI-11 filter text matches any cell case-insensitively, per group', () => {
  const byTeam = joined(filterBoard, 140, { text: 'CHIEFS', takeOnly: false });
  assert.ok(byTeam.includes('Kansas City Chiefs'));
  assert.equal(byTeam.includes('Nashville SC'), false);
  assert.equal(byTeam.includes('Los Angeles Lakers'), false);
  // The whole group survives, including its Pass spread row.
  assert.ok(byTeam.includes('spread note'));

  const byDecision = joined(filterBoard, 140, { text: '0.85', takeOnly: false });
  assert.ok(byDecision.includes('Kansas City Chiefs'));
  assert.equal(byDecision.includes('gamma note'), false);

  const none = renderBoard(filterBoard, 140, { text: 'zzzzz', takeOnly: false });
  assert.ok(none.includes('0 rows match'));
  assert.equal(none.join('\n').includes('Kansas City Chiefs'), false);
});

test('R17 FI-11 take-only and text combine with AND, and empty input keeps all rows', () => {
  const takeOnly = joined(filterBoard, 140, { text: '', takeOnly: true });
  assert.ok(takeOnly.includes('Take Chiefs -150'));
  assert.ok(takeOnly.includes('spread note'), 'the Take group keeps its Pass spread row');
  assert.equal(takeOnly.includes('Nashville SC'), false);
  assert.equal(takeOnly.includes('Los Angeles Lakers'), false);

  const both = joined(filterBoard, 140, { text: 'nashville', takeOnly: true });
  assert.ok(both.includes('0 rows match'));

  const all = joined(filterBoard, 140, { text: '', takeOnly: false });
  assert.ok(all.includes('Kansas City Chiefs') && all.includes('Nashville SC') && all.includes('Los Angeles Lakers'));
  const unfiltered = joined(filterBoard, 140);
  assert.equal(unfiltered.includes('0 rows match'), false);
});

test('R17 FI-11 filter re-renders at a second width with the filter kept (resize)', () => {
  for (const width of [140, 60]) {
    const lines = renderBoard(filterBoard, width, { text: 'chiefs', takeOnly: false });
    assert.ok(widestLine(lines) <= width, `filtered width ${width}`);
    const text = lines.join('\n');
    assert.ok(text.includes('Kansas City Chiefs'), `width ${width} lost the match`);
    assert.equal(text.includes('Los Angeles Lakers'), false, `width ${width} leaked a filtered team`);
  }
  const emptyAt60 = renderBoard(filterBoard, 60, { text: 'zzzzz', takeOnly: true });
  assert.ok(emptyAt60.join('\n').includes('0 rows match'));
  assert.ok(widestLine(emptyAt60) <= 60);
});

test('R17 FI-11 props filter by player text and take-only', () => {
  const props: SavedBoard = {
    title: 'Props',
    groups: [
      [
        [
          'Kansas City Chiefs',
          'Sat Nov 21, 6:00 PM',
          'Patrick Mahomes',
          'Passing yards over 25.5 (-110)',
          'Take 0.85',
          'Take Mahomes over 25.5 passing yards',
          'delta note',
        ],
      ],
      [
        [
          'Los Angeles Lakers',
          'Sun Nov 22, 9:30 PM',
          'LeBron James',
          'Points over 24.5 (-115)',
          'Lean 0.70',
          'Lean James over 24.5 points',
          'epsilon note',
        ],
      ],
    ],
  };
  const saved: SavedSlate = {
    savedAt: '2026-11-21T06:00:00Z',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [{ label: 'Football', games: { title: 'NFL', groups: [] }, props }],
  };
  const render = slatePages(saved)[0]?.children?.[1]?.render;
  assert.ok(render);
  const byPlayer = render(140, { text: 'mahomes', takeOnly: false }).join('\n');
  assert.ok(byPlayer.includes('Mahomes'));
  assert.ok(byPlayer.includes('Take Mahomes over 25.5 passing yards'));
  assert.equal(byPlayer.includes('LeBron James'), false);
  const takeOnly = render(140, { text: '', takeOnly: true }).join('\n');
  assert.ok(takeOnly.includes('Mahomes'));
  assert.equal(takeOnly.includes('LeBron James'), false);
});

function typeKeys(state: FilterUiState, keys: string[]) {
  return keys.reduce((next, key) => reduceFilterKey(next, key).state, state);
}

test('R17 FI-11 reducer: keys typed into the open input never navigate', () => {
  let state = reduceFilterKey(initialFilterUiState(), '/').state;
  assert.equal(state.open, true);
  // q, [, 1 and t are text while the input is open — none of them may reach
  // quit, sport cycling, digit tabs, or the take-only toggle.
  for (const key of ['q', '[', '1', 't']) {
    const result = reduceFilterKey(state, key);
    assert.equal(result.handled, true, `${JSON.stringify(key)} while open`);
    assert.equal(result.state.open, true);
    assert.equal(result.state.takeOnly, false);
    state = result.state;
  }
  assert.equal(state.buffer, 'q[1t');
  assert.equal(state.text, 'q[1t');

  state = typeKeys(state, ['\x7f', '\b']);
  assert.equal(state.buffer, 'q[');
  // Tab and arrow sequences are consumed without navigating or editing.
  for (const key of ['\t', '\x1b[C', '\x1b[Z', '\x1b[A']) {
    const result = reduceFilterKey(state, key);
    assert.equal(result.handled, true, `${JSON.stringify(key)} while open`);
    assert.equal(result.state.buffer, 'q[');
    assert.equal(result.state.open, true);
  }
  // Ctrl-C changes nothing in the reducer; presentScreen handles it before
  // the reducer so the terminal restores even while typing.
  const ctrl = reduceFilterKey(state, '\u0003');
  assert.equal(ctrl.state.buffer, 'q[');
});

test('R17 FI-11 reducer: Enter keeps, Esc clears, t toggles only when closed', () => {
  let state = typeKeys(initialFilterUiState(), ['/', 'c', 'h', 'i', 'e', 'f', 's']);
  assert.equal(state.text, 'chiefs');
  state = reduceFilterKey(state, '\r').state;
  assert.equal(state.open, false);
  assert.equal(state.text, 'chiefs', 'Enter keeps the typed filter');

  // Reopening seeds the buffer with the kept text.
  state = reduceFilterKey(state, '/').state;
  assert.equal(state.buffer, 'chiefs');
  state = reduceFilterKey(state, '\x1b').state;
  assert.equal(state.open, false);
  assert.equal(state.text, '', 'Esc while open clears the buffer');
  assert.equal(state.buffer, '');

  state = reduceFilterKey(state, 't').state;
  assert.equal(state.takeOnly, true);
  state = reduceFilterKey(state, 't').state;
  assert.equal(state.takeOnly, false);

  // Esc with a kept filter clears it; Esc with no filter keeps the old
  // no-op semantics (unhandled, so presentScreen navigation sees it).
  const kept = typeKeys(initialFilterUiState(), ['/', 'a', '\r', 't']);
  assert.equal(kept.text, 'a');
  assert.equal(kept.takeOnly, true);
  const cleared = reduceFilterKey(kept, '\x1b');
  assert.equal(cleared.handled, true);
  assert.equal(cleared.state.text, '');
  assert.equal(cleared.state.takeOnly, false);
  const idle = reduceFilterKey(initialFilterUiState(), '\x1b');
  assert.equal(idle.handled, false);
  assert.deepEqual(idle.state, initialFilterUiState());
  // q passes through when the input is closed (presentScreen quits on it).
  assert.equal(reduceFilterKey(initialFilterUiState(), 'q').handled, false);
});

test('R17 FI-11 status line shows the input, the kept filter, and fits narrow widths', () => {
  const hints = ['q exits', 'wheel scrolls'];
  const idle = screenStatusLine(initialFilterUiState(), hints, 100);
  assert.ok(idle.startsWith('q exits'));
  assert.ok(idle.includes('/ filter'));
  assert.ok(idle.includes('t take-only'));

  const kept: FilterUiState = { open: false, buffer: 'chiefs', text: 'chiefs', takeOnly: true };
  const active = screenStatusLine(kept, hints, 100);
  assert.ok(active.startsWith('Filter: "chiefs" · Take only (Esc clears)'), active);

  const open: FilterUiState = { open: true, buffer: 'chi', text: 'chi', takeOnly: false };
  const typing = screenStatusLine(open, hints, 100);
  assert.ok(typing.startsWith('/chi'));
  assert.ok(typing.includes('Enter keeps'));

  for (const width of [40, 60, 100]) {
    const long: FilterUiState = { open: false, buffer: '', text: 'christiancmccaffreyextra', takeOnly: true };
    assert.ok(cellWidth(screenStatusLine(long, hints, width)) <= width, `status at ${width}`);
    assert.ok(cellWidth(screenStatusLine({ ...open, buffer: 'christiancmccaffrey' }, hints, width)) <= width);
  }
});

test('R17 compare layout with real-length labels fits every width', () => {
  const slate = (model: string): SavedSlate => ({
    savedAt: '2026-11-21T06:00:00Z',
    model,
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        games: {
          title: 'NFL games',
          groups: [
            [
              [
                'Brighton & Hove Albion',
                'Sat Nov 21, 6:00 PM',
                '-145 / -150',
                '60.0%',
                'Take 0.85',
                'Take Brighton -145',
                'compare note',
              ],
            ],
          ],
          ticketGroups: [
            [
              [
                '53.6% market product',
                '1.87x product',
                'Brighton -145 @ FanDuel (Sat Nov 21, 4:00 PM) + Chiefs -150 @ DraftKings (Sun Nov 22, 5:00 PM)',
                'compare ticket note',
              ],
            ],
          ],
        },
        props: {
          title: 'NFL props',
          groups: [
            [
              [
                'Kansas City Chiefs',
                'Sat Nov 21, 6:00 PM',
                'Patrick Mahomes',
                'Passing yards over 25.5 (-110)',
                'Take 0.85',
                'Take Mahomes over 25.5 passing yards',
                'compare note',
              ],
            ],
          ],
        },
      },
    ],
  });
  const pages = comparisonPages(slate('jev'), slate('tail-jev'));
  const games = pages[0]?.children?.[0]?.render;
  const props = pages[0]?.children?.[1]?.render;
  assert.ok(games && props);
  for (const width of widths) {
    assert.ok(widestLine(games(width)) <= width, `compare games at ${width}`);
    assert.ok(widestLine(props(width)) <= width, `compare props at ${width}`);
  }
});
