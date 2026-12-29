import type { BoardDto, LegacyRowDto, RowDto, SlateDto, StructuredRowDto, TicketDto } from './contracts.js';
import type {
  SavedBoard,
  SavedDecision,
  SavedSlate,
  SavedSport,
  SavedTicket,
  SavedUsageSummary,
  SourceCoverage,
} from './saved-slate.js';
import { rowsHaveDate, sportsOf } from './saved-slate.js';
import { easternDay, kickoffLabel, quoteAgeLabel } from './time.js';
import { weatherBlockForDto } from './weather.js';

const GAME_DATED = ['Team', 'Date', 'Price', 'Market', 'Decision', 'Slip', 'Comment'];
const GAME_PLAIN = ['Team', 'Price', 'Market', 'Decision', 'Slip', 'Comment'];
const PROP_DATED = ['Team', 'Date', 'Player', 'Line', 'Decision', 'Slip', 'Comment'];
const PROP_PLAIN = ['Team', 'Player', 'Line', 'Decision', 'Slip', 'Comment'];

export type SavedLoad = { ok: true; slate: SavedSlate } | { ok: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isRunActor(value: unknown): boolean {
  if (!isRecord(value) || typeof value.userId !== 'string') return false;
  const userId = value.userId.trim();
  if (userId.length < 1 || userId.length > 80) return false;
  if (value.displayName == null) return true;
  return typeof value.displayName === 'string' && value.displayName.length <= 80;
}

function isGroups(value: unknown): value is string[][][] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (group) =>
      Array.isArray(group) && group.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === 'string')),
  );
}

function isDecisionList(value: unknown): value is SavedDecision[] {
  return Array.isArray(value) && value.every((item) => isDecision(item));
}

function isBookList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isSourceCoverage(value: unknown): value is SourceCoverage {
  if (!isRecord(value)) return false;
  if (typeof value.configured !== 'string' || typeof value.at !== 'string') return false;
  if (value.used != null && typeof value.used !== 'string') return false;
  if (value.reason != null && typeof value.reason !== 'string') return false;
  for (const field of ['attempted', 'answered', 'empty', 'unsupported', 'failed'] as const) {
    if (!isBookList(value[field])) return false;
  }
  return true;
}

function isScope(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.type === 'all') return true;
  if (value.type !== 'leagues' || !Array.isArray(value.leagues)) return false;
  return value.leagues.every(
    (league) => isRecord(league) && typeof league.sport === 'string' && typeof league.league === 'string',
  );
}

function isUsageSummary(value: unknown): value is SavedUsageSummary {
  if (!isRecord(value) || typeof value.at !== 'string') return false;
  for (const field of [
    'requests',
    'failures',
    'unknownCount',
    'inputTokens',
    'outputTokens',
    'durationMs',
    'cacheHits',
    'cacheMisses',
    'cacheBypasses',
  ] as const) {
    const raw = value[field];
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return false;
  }
  if (value.byStage != null) {
    if (!isRecord(value.byStage)) return false;
    for (const stage of Object.values(value.byStage)) {
      if (!isRecord(stage)) return false;
      for (const field of [
        'requests',
        'failures',
        'unknownCount',
        'inputTokens',
        'outputTokens',
        'durationMs',
      ] as const) {
        const raw = stage[field];
        if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return false;
      }
    }
  }
  return true;
}

/** Ticket legs: `quoteAt` is optional on older saves, and a string date or null when present. */
function isTicketList(value: unknown): value is SavedTicket[] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (ticket) =>
      isRecord(ticket) &&
      Array.isArray(ticket.legs) &&
      ticket.legs.every(
        (leg) =>
          isRecord(leg) &&
          (leg.quoteAt == null ||
            (typeof leg.quoteAt === 'string' && leg.quoteAt.length > 0 && !Number.isNaN(Date.parse(leg.quoteAt)))),
      ),
  );
}

function isBoard(value: unknown): value is SavedBoard {
  if (!isRecord(value) || typeof value.title !== 'string' || !isGroups(value.groups)) return false;
  if (value.note != null && typeof value.note !== 'string') return false;
  if (value.ticketGroups != null && !isGroups(value.ticketGroups)) return false;
  if (value.decisions != null && !isDecisionList(value.decisions)) return false;
  if (value.derivedDecisions != null && !isDecisionList(value.derivedDecisions)) return false;
  if (value.tickets != null && !isTicketList(value.tickets)) return false;
  if (value.sourceCoverage != null && !isSourceCoverage(value.sourceCoverage)) return false;
  return true;
}

function isDecision(value: unknown): value is SavedDecision {
  if (!isRecord(value)) return false;
  if (
    typeof value.id !== 'string' ||
    typeof value.eventId !== 'string' ||
    typeof value.market !== 'string' ||
    typeof value.team !== 'string' ||
    typeof value.action !== 'string' ||
    typeof value.slip !== 'string'
  )
    return false;
  // Provenance numbers have to stay numbers: a string or a NaN that slipped in
  // would fail grading later, so the whole file is rejected here (R13).
  for (const field of [
    'relevance',
    'confidence',
    'implied',
    'americanPrice',
    'chosenProbability',
    'providerConfidence',
    'executionMs',
  ] as const) {
    const raw = value[field];
    if (raw != null && (typeof raw !== 'number' || !Number.isFinite(raw))) return false;
  }
  if (value.point != null && (typeof value.point !== 'number' || !Number.isFinite(value.point))) return false;
  const probabilities = value.probabilities;
  if (probabilities != null) {
    if (!isRecord(probabilities)) return false;
    for (const raw of Object.values(probabilities)) {
      if (raw == null || typeof raw !== 'number' || !Number.isFinite(raw)) return false;
    }
  }
  if (value.gates != null) {
    if (!isRecord(value.gates) || typeof value.gates.verifyMin !== 'number' || !Number.isFinite(value.gates.verifyMin))
      return false;
    for (const field of ['favoriteMin', 'rerankMin', 'topK', 'maxTickets', 'propMinSampleGames'] as const) {
      const raw = value.gates[field];
      if (raw != null && (typeof raw !== 'number' || !Number.isFinite(raw))) return false;
    }
    const sizes = value.gates.ticketSizes;
    if (sizes != null && (!Array.isArray(sizes) || sizes.some((n) => typeof n !== 'number' || !Number.isFinite(n))))
      return false;
  }
  if (value.usage != null) {
    if (!isRecord(value.usage)) return false;
    for (const field of ['inputTokens', 'outputTokens'] as const) {
      const raw = value.usage[field];
      if (raw != null && (typeof raw !== 'number' || !Number.isFinite(raw))) return false;
    }
  }
  if (value.quotedAlternatives != null) {
    if (!Array.isArray(value.quotedAlternatives)) return false;
    for (const alt of value.quotedAlternatives) {
      if (
        !isRecord(alt) ||
        typeof alt.book !== 'string' ||
        typeof alt.americanPrice !== 'number' ||
        !Number.isFinite(alt.americanPrice) ||
        (alt.point != null && (typeof alt.point !== 'number' || !Number.isFinite(alt.point)))
      )
        return false;
    }
  }
  for (const field of [
    'quoteAt',
    'evidenceObservedAt',
    'evidenceCutoff',
    'provider',
    'providerModel',
    'promptVersion',
    'inputHash',
    'derivedFrom',
  ] as const) {
    const raw = value[field];
    if (raw != null && typeof raw !== 'string') return false;
  }
  if (value.firstSeen != null && !isPricePoint(value.firstSeen)) return false;
  if (value.priceHistory != null) {
    if (!Array.isArray(value.priceHistory) || value.priceHistory.length > 20) return false;
    if (!value.priceHistory.every((point) => isPricePoint(point))) return false;
  }
  return true;
}

function isPricePoint(value: unknown) {
  if (!isRecord(value)) return false;
  if (typeof value.at !== 'string' || !value.at || Number.isNaN(Date.parse(value.at))) return false;
  if (typeof value.americanPrice !== 'number' || !Number.isFinite(value.americanPrice)) return false;
  return value.point == null || (typeof value.point === 'number' && Number.isFinite(value.point));
}

/**
 * Read an old or new save. Does not invent event ids, prices, or probabilities from slip text.
 * A file whose decision rows do not validate fails here instead of opening (R13).
 */
export function loadSavedSlate(value: unknown): SavedLoad {
  if (!isRecord(value)) return { ok: false, message: 'Invalid saved slate: this file is not a slate object.' };
  if (value.savedAt != null && typeof value.savedAt !== 'string')
    return { ok: false, message: 'Invalid saved slate: savedAt is unreadable.' };
  if (value.ranBy != null && !isRunActor(value.ranBy))
    return { ok: false, message: 'Invalid saved slate: the run owner is unreadable.' };
  if (value.groups != null && !isGroups(value.groups))
    return { ok: false, message: 'Invalid saved slate: the game rows are unreadable.' };
  if (value.ticketGroups != null && !isGroups(value.ticketGroups))
    return { ok: false, message: 'Invalid saved slate: the tickets are unreadable.' };
  if (value.sports != null) {
    if (!Array.isArray(value.sports))
      return { ok: false, message: 'Invalid saved slate: the sports list is unreadable.' };
    for (const sport of value.sports) {
      if (!isRecord(sport) || typeof sport.label !== 'string')
        return { ok: false, message: 'Invalid saved slate: a sport is unreadable.' };
      // Retained-section marks on a scoped save (R20) are optional stamps.
      for (const field of ['fromSavedAt', 'fromRunId'] as const) {
        if (sport[field] != null && typeof sport[field] !== 'string')
          return { ok: false, message: 'Invalid saved slate: a sport origin mark is unreadable.' };
      }
      if (sport.leagues != null) {
        if (!Array.isArray(sport.leagues))
          return { ok: false, message: 'Invalid saved slate: the league list is unreadable.' };
        for (const league of sport.leagues) {
          if (
            !isRecord(league) ||
            typeof league.label !== 'string' ||
            !isBoard(league.games) ||
            !isBoard(league.props)
          ) {
            return {
              ok: false,
              message: 'Invalid saved slate: a league board or one of its decision rows is unreadable.',
            };
          }
          for (const field of ['fromSavedAt', 'fromRunId'] as const) {
            if (league[field] != null && typeof league[field] !== 'string') {
              return {
                ok: false,
                message: 'Invalid saved slate: a league origin mark is unreadable.',
              };
            }
          }
        }
      }
      if (sport.games != null && !isBoard(sport.games))
        return {
          ok: false,
          message: 'Invalid saved slate: a games board or one of its decision rows is unreadable.',
        };
      if (sport.props != null && !isBoard(sport.props))
        return {
          ok: false,
          message: 'Invalid saved slate: a props board or one of its decision rows is unreadable.',
        };
    }
  }
  if (value.groups == null && value.sports == null)
    return { ok: false, message: 'Invalid saved slate: this file has no board.' };
  if (value.scope != null && !isScope(value.scope))
    return { ok: false, message: 'Invalid saved slate: the run scope is unreadable.' };
  if (value.usageSummary != null && !isUsageSummary(value.usageSummary))
    return { ok: false, message: 'Invalid saved slate: the usage summary is unreadable.' };
  if (value.weather != null && !isWeatherBlock(value.weather)) delete value.weather;
  if (value.risk != null) {
    if (!isRecord(value.risk) || !isRecord(value.risk.gates))
      return { ok: false, message: 'Invalid saved slate: the risk block is unreadable.' };
    if (typeof value.risk.level !== 'number' || !Number.isFinite(value.risk.level))
      return { ok: false, message: 'Invalid saved slate: the risk level is unreadable.' };
    if (typeof value.risk.policyVersion !== 'string')
      return { ok: false, message: 'Invalid saved slate: the risk policy version is unreadable.' };
    const gates = value.risk.gates;
    for (const field of [
      'minImplied',
      'rerankMin',
      'rerankTopK',
      'verifyMin',
      'maxTickets',
      'propMinSampleGames',
    ] as const) {
      const raw = gates[field];
      if (typeof raw !== 'number' || !Number.isFinite(raw))
        return { ok: false, message: 'Invalid saved slate: a risk gate value is unreadable.' };
    }
    const sizes = gates.ticketSizes;
    if (!Array.isArray(sizes) || sizes.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
      return { ok: false, message: 'Invalid saved slate: the risk ticket sizes are unreadable.' };
    }
  }
  const slate = value as SavedSlate;
  if (!slate.savedAt) slate.savedAt = '';
  if (!slate.groups) slate.groups = [];
  if (!slate.title) slate.title = '';
  return { ok: true, slate };
}

function isWeatherBlock(value: unknown) {
  if (!isRecord(value) || typeof value.enabled !== 'boolean' || !isRecord(value.counts)) return false;
  return Array.isArray(value.games);
}

function cell(row: string[], index: number) {
  return row[index] ?? '';
}

function legacyGameRow(row: string[], dated: boolean, id: string): LegacyRowDto {
  const columns = dated ? GAME_DATED : GAME_PLAIN;
  const dateAt = dated ? 1 : -1;
  const priceAt = dated ? 2 : 1;
  const marketAt = dated ? 3 : 2;
  const decisionAt = dated ? 4 : 3;
  const slipAt = dated ? 5 : 4;
  const commentAt = dated ? 6 : 5;
  return {
    legacy: true,
    id,
    columns,
    cells: row,
    team: cell(row, 0),
    dateText: dateAt >= 0 ? cell(row, dateAt) : null,
    player: null,
    lineText: cell(row, priceAt) || null,
    marketText: cell(row, marketAt) || null,
    decisionText: cell(row, decisionAt),
    slipText: cell(row, slipAt),
    commentText: cell(row, commentAt),
  };
}

function legacyPropRow(row: string[], dated: boolean, id: string): LegacyRowDto {
  const columns = dated ? PROP_DATED : PROP_PLAIN;
  const dateAt = dated ? 1 : -1;
  const playerAt = dated ? 2 : 1;
  const lineAt = dated ? 3 : 2;
  const decisionAt = dated ? 4 : 3;
  const slipAt = dated ? 5 : 4;
  const commentAt = dated ? 6 : 5;
  return {
    legacy: true,
    id,
    columns,
    cells: row,
    team: cell(row, 0),
    dateText: dateAt >= 0 ? cell(row, dateAt) : null,
    player: cell(row, playerAt) || null,
    lineText: cell(row, lineAt) || null,
    marketText: null,
    decisionText: cell(row, decisionAt),
    slipText: cell(row, slipAt),
    commentText: cell(row, commentAt),
  };
}

function priceText(price: number | null) {
  if (price == null || !Number.isFinite(price)) return null;
  return `${price > 0 ? '+' : ''}${price}`;
}

function seenPoint(point: number | null | undefined) {
  return typeof point === 'number' && Number.isFinite(point) ? point : null;
}

/** Copy a valid history onto the row. A bad point is dropped instead of failing the seal. */
function priceSeenFields(decision: SavedDecision) {
  const seen = decision.firstSeen;
  const firstSeen =
    seen &&
    typeof seen.at === 'string' &&
    seen.at.length > 0 &&
    seen.at.length <= 40 &&
    typeof seen.americanPrice === 'number' &&
    Number.isFinite(seen.americanPrice)
      ? { americanPrice: seen.americanPrice, point: seenPoint(seen.point), at: seen.at }
      : null;
  const priceHistory = (decision.priceHistory ?? [])
    .filter(
      (point) =>
        typeof point.at === 'string' &&
        point.at.length > 0 &&
        point.at.length <= 40 &&
        typeof point.americanPrice === 'number' &&
        Number.isFinite(point.americanPrice),
    )
    .slice(0, 20)
    .map((point) => ({ at: point.at, americanPrice: point.americanPrice, point: seenPoint(point.point) }));
  return {
    ...(firstSeen ? { firstSeen } : {}),
    ...(priceHistory.length ? { priceHistory } : {}),
  };
}

function structuredRow(decision: SavedDecision, timeZone: string): StructuredRowDto {
  const confidence = typeof decision.confidence === 'number' ? decision.confidence : null;
  const pickedProbabilities: { supported?: number; contradicted?: number; unsupported?: number } = {};
  if (decision.probabilities != null) {
    for (const key of ['supported', 'contradicted', 'unsupported'] as const) {
      const raw: unknown = decision.probabilities[key];
      if (typeof raw === 'number' && Number.isFinite(raw)) pickedProbabilities[key] = raw;
    }
  }
  // The loader does not validate an alternative's market or side, so filter
  // here: a malformed alternative is dropped instead of failing the seal.
  const quotedAlternatives =
    decision.quotedAlternatives != null
      ? decision.quotedAlternatives
          .filter(
            (alt) =>
              (alt.market === 'moneyline' || alt.market === 'spread' || alt.market === 'total') &&
              typeof alt.side === 'string' &&
              typeof alt.book === 'string',
          )
          .slice(0, 12)
          .map((alt) => ({
            market: alt.market,
            side: alt.side.slice(0, 120),
            book: alt.book.slice(0, 80),
            americanPrice: alt.americanPrice,
            point: typeof alt.point === 'number' && Number.isFinite(alt.point) ? alt.point : null,
          }))
      : null;
  return {
    legacy: false,
    id: decision.id,
    eventId: decision.eventId,
    market: decision.market,
    matchup: decision.matchup,
    team: decision.team,
    opponent: decision.opponent,
    player: decision.player,
    side: decision.side,
    point: decision.point,
    kickoff: decision.kickoff,
    kickoffLabel: kickoffLabel(decision.kickoff, timeZone),
    book: decision.book,
    americanPrice: decision.americanPrice,
    priceText: priceText(decision.americanPrice),
    implied: decision.implied,
    action: decision.action,
    actionLabel: decision.actionLabel,
    slip: decision.slip,
    comment: decision.comment,
    relevance: decision.relevance,
    verdict: decision.verdict,
    confidence,
    confidenceMeaning: confidence == null ? 'not-recorded' : 'verification-confidence',
    eligibility: decision.eligibility,
    evidenceHash: decision.evidenceHash,
    warning: decision.warning,
    ...(decision.teamMark ? { teamMark: decision.teamMark } : {}),
    ...(decision.opponentMark ? { opponentMark: decision.opponentMark } : {}),
    ...(Object.keys(pickedProbabilities).length ? { probabilities: pickedProbabilities } : {}),
    ...(decision.chosenProbability != null ? { chosenProbability: decision.chosenProbability } : {}),
    ...(typeof decision.providerConfidence === 'number' && Number.isFinite(decision.providerConfidence)
      ? { providerConfidence: decision.providerConfidence }
      : {}),
    ...(decision.gates != null
      ? {
          gates: {
            favoriteMin: decision.gates.favoriteMin ?? null,
            rerankMin: decision.gates.rerankMin ?? null,
            topK: decision.gates.topK ?? null,
            verifyMin: decision.gates.verifyMin,
          },
        }
      : {}),
    // Union/string provenance is producer-shaped but not loader-validated to
    // the DTO caps, so whitelist or truncate here instead of failing the seal.
    ...(decision.dropReason === 'gate' || decision.dropReason === 'cap' ? { dropReason: decision.dropReason } : {}),
    ...(typeof decision.quoteAt === 'string' && decision.quoteAt.length <= 40 ? { quoteAt: decision.quoteAt } : {}),
    ...(decision.quoteState === 'cached' || decision.quoteState === 'live' ? { quoteState: decision.quoteState } : {}),
    ...priceSeenFields(decision),
    ...(quotedAlternatives != null ? { quotedAlternatives } : {}),
    ...(typeof decision.evidenceObservedAt === 'string' && decision.evidenceObservedAt.length <= 40
      ? { evidenceObservedAt: decision.evidenceObservedAt }
      : {}),
    ...(typeof decision.evidenceCutoff === 'string' && decision.evidenceCutoff.length <= 40
      ? { evidenceCutoff: decision.evidenceCutoff }
      : {}),
    ...(typeof decision.provider === 'string' ? { provider: decision.provider.slice(0, 120) } : {}),
    ...(typeof decision.providerModel === 'string' ? { providerModel: decision.providerModel.slice(0, 120) } : {}),
    ...(typeof decision.promptVersion === 'string' ? { promptVersion: decision.promptVersion.slice(0, 40) } : {}),
    ...(typeof decision.marketKey === 'string' ? { marketKey: decision.marketKey.slice(0, 120) } : {}),
    ...(typeof decision.derivedFrom === 'string' && decision.derivedFrom.length <= 40
      ? { derivedFrom: decision.derivedFrom }
      : {}),
  };
}

function legacyTicket(group: string[][], index: number): TicketDto {
  const row = group[0] ?? [];
  return {
    legacy: true,
    id: `legacy-ticket-${index + 1}`,
    summary: row[2] ?? '',
    legs: [],
    marketProduct: null,
    decimalProduct: null,
    assumptions: [
      'Stored ticket text. The book, quote time, and event id were not recorded on this save.',
      'The hit and payout cells are the text that was saved. They are not recalculated here.',
    ],
    comment: row[3] ?? null,
  };
}

function structuredTicket(ticket: SavedTicket): TicketDto {
  const legPhrase = (leg: SavedTicket['legs'][number]) =>
    typeof leg.phrase === 'string' && leg.phrase ? leg.phrase.slice(0, 120) : null;
  return {
    legacy: false,
    id: ticket.id,
    summary: ticket.legs
      .map((leg) => {
        const price = priceText(leg.americanPrice);
        const phrase = legPhrase(leg);
        const label = phrase ? `${leg.team} ${phrase}` : leg.team;
        return price ? `${label} ${price}` : label;
      })
      .join(' + '),
    legs: ticket.legs.map((leg) => {
      const phrase = legPhrase(leg);
      return {
        team: leg.team,
        priceText: priceText(leg.americanPrice),
        book: leg.book,
        kickoff: leg.kickoff,
        eventId: leg.eventId,
        ...(typeof leg.decisionId === 'string' && leg.decisionId ? { decisionId: leg.decisionId.slice(0, 240) } : {}),
        ...(phrase ? { phrase } : {}),
        ...(typeof leg.quoteAt === 'string' && leg.quoteAt ? { quoteAt: leg.quoteAt.slice(0, 40) } : {}),
        ...(leg.teamMark ? { teamMark: leg.teamMark } : {}),
      };
    }),
    marketProduct: ticket.marketProduct,
    decimalProduct: ticket.decimalProduct,
    assumptions: ticket.assumptions,
    comment: ticket.comment,
  };
}

function boardRows(board: SavedBoard, kind: 'games' | 'props', prefix: string, timeZone: string): RowDto[] {
  // Derived decisions sit beside the row-aligned decisions list in the save;
  // the browser DTO carries them as rows so counts, flips, and Compare see them.
  const decisions = [...(board.decisions ?? []), ...(board.derivedDecisions ?? [])].filter(isDecision);
  if (decisions.length) return decisions.map((decision) => structuredRow(decision, timeZone));
  const dated = rowsHaveDate(board.groups);
  return board.groups.flatMap((group, groupIndex) =>
    group.map((row, rowIndex) => {
      const id = `${prefix}-${groupIndex + 1}-${rowIndex + 1}`;
      return kind === 'props' ? legacyPropRow(row, dated, id) : legacyGameRow(row, dated, id);
    }),
  );
}

/** A relative age frozen into an old cache sentence, such as `(4m ago)`. */
export function stripFrozenAge(note: string) {
  return note.replace(/\s\((?:\d+m ago|\d+h ago|\d+d ago)\)/g, '');
}

function boardDto(
  board: SavedBoard | undefined,
  kind: 'games' | 'props',
  prefix: string,
  timeZone: string,
  now: number,
  staleAfterHours: number,
): BoardDto {
  const source = board ?? { title: kind === 'props' ? 'Props' : 'Games', groups: [] };
  const tickets =
    kind === 'games'
      ? source.tickets?.length
        ? source.tickets.map(structuredTicket)
        : (source.ticketGroups ?? []).map(legacyTicket)
      : [];
  // The loader checks string-ness only, so a >40-char label would fail the
  // seal. Filter non-string entries (corrupt saves), slice, then truncate.
  const bookLabels = (labels: unknown): string[] | null =>
    Array.isArray(labels)
      ? labels
          .filter((label): label is string => typeof label === 'string')
          .slice(0, 8)
          .map((label) => label.slice(0, 40))
      : null;
  const coverage = source.sourceCoverage;
  const strippedNote = source.note ? stripFrozenAge(source.note) : null;
  const note = strippedNote && strippedNote.length > 4000 ? `${strippedNote.slice(0, 3999)}…` : strippedNote;
  return {
    title: source.title,
    note,
    kind,
    rows: boardRows(source, kind, prefix, timeZone),
    tickets,
    quoteAt: source.oddsAt ?? null,
    quoteAge: quoteAgeLabel(source.oddsAt, now, staleAfterHours),
    cached: typeof source.cached === 'boolean' ? source.cached : null,
    sourceHealth: coverage ? 'recorded' : 'not-recorded',
    booksAnswered: coverage ? bookLabels(coverage.answered) : null,
    ...(coverage
      ? {
          booksEmpty: bookLabels(coverage.empty),
          booksUnsupported: bookLabels(coverage.unsupported),
          booksFailed: bookLabels(coverage.failed),
          sourceUsed: typeof coverage.used === 'string' ? coverage.used.slice(0, 40) : null,
          coverageReason: typeof coverage.reason === 'string' ? coverage.reason.slice(0, 400) : null,
        }
      : {}),
    ...(source.availability === 'ready' || source.availability === 'empty' || source.availability === 'failed'
      ? { availability: source.availability }
      : {}),
  };
}

export function sourceLabel(source: string | null | undefined) {
  if (source === 'fanduel') return 'FanDuel';
  if (source === 'draftkings') return 'DraftKings';
  if (source === 'betmgm') return 'BetMGM';
  if (source === 'caesars') return 'Caesars';
  if (source === 'books') return 'All books';
  if (source === 'the-odds-api') return 'The Odds API';
  return null;
}

export function modelLabel(model: string | null | undefined) {
  if (model === 'jev') return 'Jev';
  if (model === 'tail-jev' || model === 'autojev') return 'Tail-Jev';
  return null;
}

function provenanceOf(sports: SavedSport[], dtoSports: SlateDto['sports'], schemaVersion?: 1): SlateDto['provenance'] {
  let structured = 0;
  let legacy = 0;
  for (const sport of dtoSports) {
    for (const league of sport.leagues) {
      for (const row of [...league.games.rows, ...league.props.rows]) {
        if (row.legacy) legacy += 1;
        else structured += 1;
      }
    }
  }
  if (structured && legacy) return 'mixed';
  if (structured) return 'structured';
  if (!legacy && schemaVersion === 1) return 'structured';
  if (legacy || sports.length) return 'legacy';
  return 'legacy';
}

function countsOf(slate: SlateDto): SlateDto['counts'] {
  if (slate.provenance !== 'structured') {
    return {
      favorites: null,
      take: null,
      lean: null,
      pass: null,
      noCall: null,
      tickets: null,
      legacy: true,
    };
  }
  const counts = { favorites: 0, take: 0, lean: 0, pass: 0, noCall: 0, tickets: 0, legacy: false };
  for (const sport of slate.sports) {
    for (const league of sport.leagues) {
      counts.tickets += league.games.tickets.length;
      for (const row of [...league.games.rows, ...league.props.rows]) {
        if (row.legacy) continue;
        if (row.market === 'moneyline') counts.favorites += 1;
        if (row.action === 'take') counts.take += 1;
        else if (row.action === 'lean') counts.lean += 1;
        else if (row.action === 'pass' || row.action === 'dropped') counts.pass += 1;
        else counts.noCall += 1;
      }
    }
  }
  return counts;
}

export type SlateViewOptions = {
  runId: string;
  revision?: number;
  timeZone?: string;
  now?: number;
  /** Hours after which the quote-age line adds "Prices Nh old". Default 3. */
  staleAfterHours?: number;
};

/** Adapt a save for the browser. Legacy rows keep their stored text and do not gain numeric fields. */
export function slateDto(saved: SavedSlate, options: SlateViewOptions): SlateDto {
  const timeZone = options.timeZone === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'America/New_York';
  const now = options.now ?? Date.now();
  const staleAfterHours = options.staleAfterHours ?? 3;
  const sports = sportsOf(saved);
  const dtoSports = sports.map((sport) => ({
    label: sport.label,
    leagues: (
      sport.leagues ?? [
        {
          label: sport.label,
          short: undefined,
          games: sport.games ?? { title: sport.label, groups: [] },
          props: sport.props ?? { title: 'Props', groups: [] },
        },
      ]
    ).map((league) => ({
      label: league.label,
      short: league.short ?? null,
      games: boardDto(league.games, 'games', `${sport.label}-${league.label}-games`, timeZone, now, staleAfterHours),
      props: boardDto(league.props, 'props', `${sport.label}-${league.label}-props`, timeZone, now, staleAfterHours),
    })),
  }));
  const provenance = provenanceOf(sports, dtoSports, saved.schemaVersion);
  const warnings: string[] = [];
  if (provenance !== 'structured') {
    warnings.push(
      'This save stores decision text. Relevance, verification confidence, and book quotes were not recorded as numbers.',
    );
  }
  const anySourceCoverage = dtoSports.some((sport) =>
    sport.leagues.some(
      (league) => league.games.sourceHealth === 'recorded' || league.props.sourceHealth === 'recorded',
    ),
  );
  if (saved.oddsSource === 'books' && !anySourceCoverage) {
    warnings.push('The configured source is all books. Which books answered was not recorded on this save.');
  }
  if (saved.oddsDay) {
    warnings.push(
      `Prices are the odds saved on ${saved.oddsDay} (Eastern). Evidence may be current. This is not a frozen backtest.`,
    );
  }
  if (saved.scope?.type === 'leagues') {
    warnings.push(
      `Scoped save: this run built ${saved.scope.leagues.map((league) => league.league).join(', ')}. ` +
        'Sections marked from an earlier run keep that run\u2019s saved time.',
    );
  }
  const oddsDayFromSavedAt = !saved.oddsDay && !saved.oddsAt && Boolean(saved.savedAt);
  const slate: SlateDto = {
    runId: options.runId,
    revision: options.revision ?? 0,
    savedAt: saved.savedAt,
    status: saved.status ?? 'stored',
    model: saved.model ?? null,
    modelLabel: modelLabel(saved.model),
    oddsSource: saved.oddsSource ?? null,
    oddsSourceLabel: sourceLabel(saved.oddsSource),
    oddsDay: saved.oddsDay ?? (saved.oddsAt || saved.savedAt ? easternDay(saved.oddsAt || saved.savedAt) : null),
    oddsAt: saved.oddsAt ?? null,
    ...(oddsDayFromSavedAt ? { oddsDayFromSavedAt: true } : {}),
    provenance,
    sports: dtoSports,
    counts: {
      favorites: null,
      take: null,
      lean: null,
      pass: null,
      noCall: null,
      tickets: null,
      legacy: true,
    },
    warnings,
  };
  const weather = weatherBlockForDto(saved.weather);
  if (weather) slate.weather = weather;
  slate.counts = countsOf(slate);
  return slate;
}

type DecisionKeyParts = {
  market: string;
  eventId: string;
  id: string;
  player: string | null;
  side: string | null;
  point: number | null;
  /** The row's team. Props carry it so two no-line rows of one game, or two
   *  same-named players, never share an identity. */
  team?: string | null;
};

/** The shared decision identity (R14). A prop or a total is keyed by the
 *  number, not the chosen side, so an Over on one save meets an Under on the
 *  other. A prop keeps its stat in the key through the row id's market
 *  segment, which names it, and carries the team so a no-line annotation of
 *  one team cannot meet another team's. SavedDecision rows and saved-slate DTO
 *  rows both carry these fields, so the terminal compare and the API join
 *  agree. */
export function decisionKeyOf(row: DecisionKeyParts) {
  if (row.market === 'prop') {
    const parts = row.id.split(':');
    if (row.id.endsWith(':missing')) {
      const stat = parts.at(-2) ?? '';
      return [row.eventId, 'prop', stat, row.team ?? '', row.player ?? '', row.point ?? ''].join('|');
    }
    const stat = parts.at(-3) ?? '';
    const eventId = parts.slice(0, -3).join(':');
    return [eventId || row.eventId, 'prop', stat, row.team ?? '', row.player ?? '', row.point ?? ''].join('|');
  }
  if (row.market === 'total') return [row.eventId, 'total', row.point ?? ''].join('|');
  return [row.eventId, row.market, row.player ?? '', row.side ?? '', row.point ?? ''].join('|');
}

export function decisionKey(row: RowDto) {
  if (row.legacy) return null;
  return decisionKeyOf(row);
}

export function legacyKey(row: LegacyRowDto) {
  return [
    row.dateText ?? '',
    row.team.trim().toLowerCase(),
    row.player ?? '',
    row.marketText ?? '',
    row.lineText ?? '',
  ].join('|');
}
