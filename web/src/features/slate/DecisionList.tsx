import { Fragment, memo, type ReactNode, useEffect, useRef, useState } from 'react';
import type { RowDto } from '../../../../shared/contracts.js';
import type { SavedStartersGame, SavedWeatherGame } from '../../../../shared/saved-slate.js';
import { gameStarters, starterHeaderText } from '../../../../shared/starters.js';
import { weatherHeaderText, weatherOffForLeague } from '../../../../shared/weather.js';
import { Badge, type BadgeTone } from '../../components/Badge';
import { MOTION, staggerIn } from '../../motion/animate';
import { useMotion } from '../../motion/preferences';
import { trackUsage } from '../../telemetry/usage';
import {
  actionClass,
  badgeActionLabel,
  badgeCheckScore,
  isPlaceholderProp,
  isSpreadFlip,
  kickoffText,
  marketLine,
  propMarketName,
  rowTitle,
  SPREAD_FLIP_TEXT,
} from '../format';
import { CrestMark } from './Crest';
import { resolveCrest, type TeamMark, useCrestVersion } from './crests';
import type { SlateGroup } from './grouping';
import { METER_LEGEND_TEXT, Meter, meterSummaryText, percentText, twoDecimalText } from './meters';
import styles from './slate.module.css';
import { gameWeather, WeatherAtGame } from './WeatherFacts';

const TONE: Record<string, BadgeTone> = { take: 'take', lean: 'lean', pass: 'pass', call: 'call' };

type StructuredRow = Extract<RowDto, { legacy: false }>;

export function DecisionList({
  id,
  label,
  rows,
  groups,
  propsMode = false,
  selectedId,
  staggerKey,
  league,
  sport,
  query,
  onOpen,
  weatherGames,
  starterGames,
}: {
  id?: string;
  label: string;
  rows: readonly RowDto[];
  /** When present, rows render inside matchup groups. */
  groups?: readonly SlateGroup[];
  /** Props groups: player-led selections, team subheads, and labeled heads. */
  propsMode?: boolean;
  selectedId: string | null;
  staggerKey: string;
  league: string;
  sport: string;
  query: string;
  onOpen: (row: RowDto, trigger: HTMLButtonElement) => void;
  /** Games from a weather-on run. Omitted when weather was off. */
  weatherGames?: readonly SavedWeatherGame[];
  /** NHL and MLB starter rows. Omitted on older saves and when the reads were skipped. */
  starterGames?: readonly SavedStartersGame[];
}) {
  const crestVersion = useCrestVersion();
  const [openWeather, setOpenWeather] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  const { resolved, paused } = useMotion();
  // biome-ignore lint/correctness/useExhaustiveDependencies: staggerKey is the entrance trigger; search/action filters must not replay it
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll('[data-decision-row]')).slice(0, MOTION.staggerCap);
    staggerIn(nodes, resolved, paused);
    // Search and action filters must not replay this entrance.
  }, [staggerKey, resolved, paused]);

  function toggleWeather(key: string) {
    setOpenWeather((current) => {
      const next = current === key ? null : key;
      if (next) trackUsage('weather_panel_opened', { place: 'header' });
      return next;
    });
  }

  const grouped = groups !== undefined;
  const shown = grouped ? groups.reduce((count, group) => count + group.rows.length, 0) : rows.length;
  const gatesHead = grouped && groups.some((group) => group.header);
  const showLegend = shown > 0 && gatesHead;
  const legendId = id ? `${id}-legend` : undefined;

  return (
    <section
      ref={ref}
      id={id}
      className={grouped ? `${styles.list} ${styles.listGrouped}` : styles.list}
      aria-label={label}
      aria-describedby={showLegend ? legendId : undefined}
    >
      {shown ? (
        <div className={styles.head} data-pane="" data-sticky="" aria-hidden="true">
          <span>Selection</span>
          <span>{gatesHead ? 'Gates' : 'Kickoff'}</span>
          <span className={styles.marketHead}>Market</span>
          <span>Price</span>
          <span>Action</span>
        </div>
      ) : null}
      {showLegend ? (
        <p className={styles.meterLegend} id={legendId}>
          {METER_LEGEND_TEXT}
        </p>
      ) : null}
      {grouped
        ? groups.map((group) => {
            const inProps = propsMode && group.header;
            const subheadTeams = new Set(Object.values(group.subheadBefore ?? {}));
            const headEvent = group.headerRow && !group.headerRow.legacy ? group.headerRow.eventId : undefined;
            const body: ReactNode[] = [];
            for (const row of group.rows) {
              const subhead = inProps ? group.subheadBefore?.[row.id] : undefined;
              if (subhead) {
                body.push(
                  <div key={`${group.key}-subhead-${row.id}`} className={styles.teamSubhead}>
                    {subhead}
                  </div>,
                );
              }
              body.push(
                <DecisionRow
                  key={row.id}
                  row={row}
                  grouped={group.header}
                  propsMode={inProps}
                  hasTeamSubhead={inProps && subheadTeams.has(row.team)}
                  selectedId={selectedId}
                  league={league}
                  sport={sport}
                  query={query}
                  onOpen={onOpen}
                  crestVersion={crestVersion}
                />,
              );
            }
            if (!group.header) return <Fragment key={group.key}>{body}</Fragment>;
            return (
              <div className={styles.group} key={group.key}>
                {group.headerRow && !group.headerRow.legacy ? (
                  inProps ? (
                    <GroupHead
                      row={group.headerRow}
                      league={league}
                      sport={sport}
                      title={group.headerLabel}
                      crests={propsGroupCrests(group, league, sport)}
                      game={gameWeather(weatherGames, headEvent)}
                      starterGame={gameStarters(starterGames, headEvent)}
                      open={openWeather === group.key}
                      onToggle={() => toggleWeather(group.key)}
                    />
                  ) : (
                    <GroupHead
                      row={group.headerRow}
                      league={league}
                      sport={sport}
                      game={gameWeather(weatherGames, headEvent)}
                      starterGame={gameStarters(starterGames, headEvent)}
                      open={openWeather === group.key}
                      onToggle={() => toggleWeather(group.key)}
                    />
                  )
                ) : null}
                {openWeather === group.key ? (
                  <div className={styles.wxOpen}>
                    <WeatherAtGame
                      game={gameWeather(weatherGames, headEvent)}
                      off={weatherOffForLeague(weatherGames, league)}
                    />
                  </div>
                ) : null}
                {body}
              </div>
            );
          })
        : rows.map((row) => (
            <DecisionRow
              key={row.id}
              row={row}
              grouped={false}
              selectedId={selectedId}
              league={league}
              sport={sport}
              query={query}
              onOpen={onOpen}
              crestVersion={crestVersion}
            />
          ))}
    </section>
  );
}

// Memoized so a board with hundreds of rows does not re-render every row on
// each keystroke or crest load. crestVersion is a prop (not just the hook in
// the parent) so a league crest arriving still re-renders the rows once.
const DecisionRow = memo(function DecisionRow({
  row,
  grouped,
  propsMode = false,
  hasTeamSubhead = false,
  selectedId,
  league,
  sport,
  query,
  onOpen,
}: {
  row: RowDto;
  grouped: boolean;
  propsMode?: boolean;
  hasTeamSubhead?: boolean;
  selectedId: string | null;
  league: string;
  sport: string;
  query: string;
  onOpen: (row: RowDto, trigger: HTMLButtonElement) => void;
  crestVersion: number;
}) {
  const tone = TONE[actionClass(row.legacy ? row.decisionText : row.action)] ?? 'pass';
  const groupedStructured = grouped && !row.legacy;
  const priceText = row.legacy ? row.lineText || 'Not recorded' : priceBook(row);
  const checkBadge = badgeCheckScore(row);
  const checkSuffix = checkBadge ? ` — check score ${checkBadge.value} of ${checkBadge.bar} needed` : null;
  const checkAria = checkBadge ? `${checkBadge.word}${checkSuffix}` : undefined;
  const flip = isSpreadFlip(row);
  const meterSummary =
    groupedStructured && !(propsMode && isPlaceholderProp(row)) ? meterSummaryText(row, propsMode) : '';
  const labelledBy = [
    `${row.id}-sel`,
    // The kickoff and the market cell are visible in a flat row but had no
    // part of the name, so the row's visible text was not all in its
    // accessible name (WCAG 2.5.3). Both join the labelledby list now.
    groupedStructured ? null : `${row.id}-kick`,
    `${row.id}-mkt`,
    `${row.id}-price`,
    `${row.id}-act`,
    meterSummary ? `${row.id}-meters` : null,
  ]
    .filter(Boolean)
    .join(' ');
  const selectionAriaLabel =
    groupedStructured && propsMode && hasTeamSubhead && row.team
      ? `${row.player ?? marketLine(row)} · ${row.team}`
      : undefined;
  return (
    <button
      type="button"
      className={styles.row}
      data-glass=""
      data-decision-row=""
      aria-haspopup="dialog"
      aria-expanded={selectedId === row.id}
      aria-labelledby={labelledBy}
      onClick={(event) => onOpen(row, event.currentTarget)}
    >
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-labelledby target; this label is part of the row button's accessible name */}
      <span className={styles.selection} id={`${row.id}-sel`} aria-label={selectionAriaLabel}>
        {groupedStructured && propsMode ? (
          <span className={styles.selectionText}>
            {/* With a team subhead overhead the visible team tail is dropped;
                the sr tail keeps the full "Player · Team" in the row name. */}
            <strong>
              <Hit
                text={
                  row.team && !hasTeamSubhead ? `${row.player ?? marketLine(row)} ·` : (row.player ?? marketLine(row))
                }
                query={query}
              />
            </strong>
            {row.team ? (
              hasTeamSubhead ? (
                <span className="sr">
                  <Hit text={` · ${row.team}`} query={query} />
                </span>
              ) : (
                <span className={styles.selectionTeam}>
                  <Hit text={` ${row.team}`} query={query} />
                </span>
              )
            ) : null}
          </span>
        ) : groupedStructured ? (
          row.market === 'moneyline' ? (
            <strong className={styles.selectionText}>
              <Hit text={row.team} query={query} />
            </strong>
          ) : (
            <span className={styles.selectionText}>
              <Hit text={marketLine(row)} query={query} />
            </span>
          )
        ) : (
          <>
            <CrestMark crests={rowCrests(row, league, sport)} />
            <SelectionText text={rowTitle(row)} stored={row.legacy} query={query} />
          </>
        )}
      </span>
      {groupedStructured ? (
        <span className={styles.gates}>
          <ThresholdMeters row={row} propsMode={propsMode} />
          {meterSummary ? (
            <span className="sr" id={`${row.id}-meters`}>
              {meterSummary}
            </span>
          ) : null}
        </span>
      ) : (
        <span className={styles.kick} id={`${row.id}-kick`}>
          {kickoffText(row)}
        </span>
      )}
      <span className={styles.market} id={`${row.id}-mkt`}>
        <MarketCell row={row} query={query} />
      </span>
      <span className={styles.price} id={`${row.id}-price`}>
        {priceText}
      </span>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-labelledby target; this label is part of the row button's accessible name */}
      <span className={styles.action} id={`${row.id}-act`} aria-label={flip ? undefined : checkAria}>
        <Badge tone={tone}>{badgeActionLabel(row)}</Badge>
        {checkSuffix ? <span className="sr">{checkSuffix}</span> : null}
        {flip ? <span className={styles.flipNote}>{SPREAD_FLIP_TEXT}</span> : null}
        {groupedStructured ? (
          <span className={styles.chev} aria-hidden="true">
            ›
          </span>
        ) : null}
      </span>
    </button>
  );
});

/**
 * Matchup header over a group: crest pair, matchup or race name, kickoff. A
 * plain div, never a row. Props groups pass their distinct-team label and
 * crests instead of the lead row's matchup pair.
 */
function GroupHead({
  row,
  league,
  sport,
  title,
  crests,
  game,
  starterGame,
  open,
  onToggle,
}: {
  row: StructuredRow;
  league: string;
  sport: string;
  title?: string;
  crests?: readonly ReturnType<typeof resolveCrest>[];
  game?: SavedWeatherGame;
  starterGame?: SavedStartersGame;
  open?: boolean;
  onToggle?: () => void;
}) {
  const formula = sport === 'Formula 1';
  const summary = game ? weatherHeaderText(game) : null;
  const starters = starterGame ? starterHeaderText(starterGame) : null;
  const indoor = game?.status === 'not-applicable';
  return (
    <div className={styles.groupHead}>
      {formula ? null : <CrestMark crests={crests ?? matchupCrests(row, league)} />}
      <span className={styles.groupMatch}>{formula ? row.opponent : (title ?? row.matchup)}</span>
      <span className={styles.groupKick}>{kickoffText(row)}</span>
      {starters ? <span className={styles.starterLine}>{starters}</span> : null}
      {summary && onToggle ? (
        <button
          type="button"
          className={indoor ? `${styles.wxButton} ${styles.wxButtonIndoor}` : styles.wxButton}
          aria-expanded={open === true}
          onClick={onToggle}
        >
          {summary}
        </button>
      ) : null}
    </div>
  );
}

/** One crest per distinct team in a props group, marked from that team's first row. */
function propsGroupCrests(group: SlateGroup, league: string, sport: string) {
  const formula = sport === 'Formula 1';
  const firstByTeam = new Map<string, StructuredRow>();
  for (const row of group.rows) {
    if (row.legacy || firstByTeam.has(row.team)) continue;
    firstByTeam.set(row.team, row);
  }
  return [...firstByTeam.values()].map((row) =>
    resolveCrest(row.team, formula ? null : league, row.teamMark ?? null, { formula }),
  );
}

/**
 * Threshold meters for one grouped games row. The bar and tick are decorative;
 * the numbers beside them carry the reading. Fills stay neutral so a meter
 * never reads as a verdict.
 */
function ThresholdMeters({ row, propsMode = false }: { row: StructuredRow; propsMode?: boolean }) {
  // Placeholder props posted no line, so their gates cell stays blank.
  // Prop rows carry no rerank reading, so relevance never meters on props.
  if (propsMode && isPlaceholderProp(row)) return null;
  const gates = row.gates;
  const meters: ReactNode[] = [];
  if (row.implied != null) {
    meters.push(
      <Meter
        key="implied"
        label="Price chance"
        value={row.implied}
        gate={row.market === 'moneyline' ? (gates?.favoriteMin ?? null) : null}
        format={percentText}
      />,
    );
  }
  if (!propsMode && row.relevance != null) {
    meters.push(
      <Meter
        key="relevance"
        label="Rank score"
        value={row.relevance}
        gate={gates?.rerankMin ?? null}
        format={twoDecimalText}
        suffix={row.dropReason === 'gate' ? 'dropped' : row.dropReason === 'cap' ? 'at cap' : undefined}
      />,
    );
  }
  const verify = row.chosenProbability ?? row.confidence;
  if (verify != null) {
    meters.push(
      <Meter key="verify" label="Check" value={verify} gate={gates?.verifyMin ?? null} format={twoDecimalText} />,
    );
  }
  if (!meters.length) return null;
  return <span className={styles.meters}>{meters}</span>;
}

/** The one place the search matched, wrapped in a quiet lean mark. The comment is not on the row, so it never highlights. */
function Hit({ text, query }: { text: string; query: string }) {
  const needle = query.trim();
  if (!needle) return <>{text}</>;
  const at = text.toLowerCase().indexOf(needle.toLowerCase());
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className={styles.hit}>{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

function SelectionText({ text, stored, query }: { text: string; stored: boolean; query: string }) {
  const at = text.split(/\s@\s/);
  const [left, right] = at.length === 2 ? at : [];
  return (
    <span className={styles.selectionText}>
      {stored ? <Badge>Older save</Badge> : null}
      {left !== undefined && right !== undefined ? (
        <span className={styles.match}>
          <span>
            <Hit text={left} query={query} />
          </span>
          <span className={styles.at}>@</span>
          <span>
            <Hit text={right} query={query} />
          </span>
        </span>
      ) : (
        <span className={styles.wrap}>
          <Hit text={text} query={query} />
        </span>
      )}
    </span>
  );
}

function MarketCell({ row, query }: { row: RowDto; query: string }) {
  const text = marketLine(row);
  const name = row.legacy ? null : propMarketName(row);
  if (!name) return <Hit text={text} query={query} />;
  return (
    <>
      <Hit text={text} query={query} />{' '}
      <strong className={styles.propName}>
        <Hit text={name} query={query} />
      </strong>
    </>
  );
}

function rowCrests(row: RowDto, league: string, sport: string) {
  const formula = sport === 'Formula 1';
  if (row.legacy) return [resolveCrest(row.team, formula ? null : league, null, { formula })];
  if (row.market === 'total') return matchupCrests(row, league, sport);
  return [resolveCrest(row.team, formula ? null : league, row.teamMark ?? null, { formula })];
}

/** The crest pair for both names in a matchup, whichever market opened the row. */
function matchupCrests(row: StructuredRow, league: string, sport?: string) {
  const formula = sport === 'Formula 1';
  return matchupNames(row).map((name) => resolveCrest(name, formula ? null : league, markFor(row, name), { formula }));
}

function matchupNames(row: Extract<RowDto, { legacy: false }>) {
  const parts = row.matchup
    .split(/\s@\s/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 2) return parts;
  return [row.team, row.opponent].filter(Boolean);
}

function markFor(row: Extract<RowDto, { legacy: false }>, name: string): TeamMark | null {
  if (name === row.team) return row.teamMark ?? null;
  if (name === row.opponent) return row.opponentMark ?? null;
  return null;
}

function priceBook(row: Extract<RowDto, { legacy: false }>) {
  return [row.priceText, row.book].filter(Boolean).join(' · ') || 'Not recorded';
}
