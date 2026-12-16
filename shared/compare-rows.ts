import type { CompareDto, RowDto, SlateDto } from './contracts.js';
import { decisionKey, legacyKey } from './legacy.js';

export type Indexed = { row: RowDto; sport: string; league: string };
export type JoinedSide = Indexed | null;

export type JoinState =
  'comparable' | 'different-line' | 'different-evidence' | 'one-missing' | 'ambiguous' | 'incomparable';

export type JoinedRow = {
  key: string;
  state: JoinState;
  note: string;
  left: JoinedSide;
  right: JoinedSide;
  /** A structured pair where a side never recorded an evidence hash (R14). */
  lacksEvidence: boolean;
  /** True when the two saves picked opposite sides of one number (R14): the
   *  pair joins, and agreement scores it as a disagreement. */
  sideFlip: boolean;
};

function sideOf(row: RowDto, sport: string, league: string): CompareDto['rows'][number]['left'] {
  if (row.legacy) {
    return {
      label: [row.team, row.player, row.marketText].filter(Boolean).join(' · '),
      action: null,
      priceText: null,
      lineText: row.lineText,
      confidence: null,
      sport,
      league,
    };
  }
  const line = row.point == null ? row.side : `${row.side ?? ''} ${row.point}`.trim();
  return {
    label: [row.matchup, row.player, row.market].filter(Boolean).join(' · '),
    action: row.action,
    priceText: row.priceText,
    lineText: line || null,
    confidence: row.confidence,
    sport,
    league,
  };
}

function pushMap(map: Map<string, Indexed[]>, key: string, indexed: Indexed) {
  const list = map.get(key) ?? [];
  list.push(indexed);
  map.set(key, list);
}

function indexOf(rows: Indexed[]) {
  const structured = new Map<string, Indexed[]>();
  const legacy = new Map<string, Indexed[]>();
  for (const indexed of rows) {
    const row = indexed.row;
    if (row.legacy) pushMap(legacy, legacyKey(row), indexed);
    else {
      const key = decisionKey(row);
      if (key) pushMap(structured, key, indexed);
    }
  }
  return { structured, legacy };
}

/** Join two saves' rows on the shared decision keys (R14). A prop or total
 *  meets by its number, a moneyline or spread by event, market, side, and
 *  point; legacy rows meet on date, team, player, market, and line text, and
 *  a repeated identity is flagged ambiguous instead of forced. */
export function joinRows(leftRows: Indexed[], rightRows: Indexed[]): JoinedRow[] {
  const a = indexOf(leftRows);
  const b = indexOf(rightRows);
  const rows: JoinedRow[] = [];

  const take = (
    key: string,
    leftRows: Indexed[] | undefined,
    rightRows: Indexed[] | undefined,
    kind: 'structured' | 'legacy',
  ) => {
    const leftAmbiguous = (leftRows?.length ?? 0) > 1;
    const rightAmbiguous = (rightRows?.length ?? 0) > 1;
    if (leftAmbiguous || rightAmbiguous) {
      rows.push({
        key,
        state: 'ambiguous',
        note: 'More than one saved row shares this identity, so they are not matched.',
        left: leftRows?.[0] ?? null,
        right: rightRows?.[0] ?? null,
        lacksEvidence: false,
        sideFlip: false,
      });
      return;
    }
    const leftRow = leftRows?.[0] ?? null;
    const rightRow = rightRows?.[0] ?? null;
    if (!leftRow || !rightRow) {
      rows.push({
        key,
        state: 'one-missing',
        note: leftRow ? 'Only the left save has this row.' : 'Only the right save has this row.',
        left: leftRow,
        right: rightRow,
        lacksEvidence: false,
        sideFlip: false,
      });
      return;
    }
    if (kind === 'legacy' || leftRow.row.legacy || rightRow.row.legacy) {
      rows.push({
        key,
        state: 'incomparable',
        note: 'Legacy text cannot be compared as the same decision. The stored cells are shown side by side.',
        left: leftRow,
        right: rightRow,
        lacksEvidence: false,
        sideFlip: false,
      });
      return;
    }
    const lacksEvidence = !leftRow.row.evidenceHash || !rightRow.row.evidenceHash;
    if (
      leftRow.row.evidenceHash &&
      rightRow.row.evidenceHash &&
      leftRow.row.evidenceHash !== rightRow.row.evidenceHash
    ) {
      rows.push({
        key,
        state: 'different-evidence',
        note: 'The stored evidence differs, so this row is left out of agreement.',
        left: leftRow,
        right: rightRow,
        lacksEvidence,
        sideFlip: false,
      });
      return;
    }
    // Totals and props join without the side, so a saved Over meets a saved
    // Under. That is a disagreement to score, not a moved line: the number and
    // the price are what a line move is made of.
    const sideFlip = leftRow.row.side != null && rightRow.row.side != null && leftRow.row.side !== rightRow.row.side;
    const lineDiffers = leftRow.row.priceText !== rightRow.row.priceText || leftRow.row.point !== rightRow.row.point;
    if (lineDiffers) {
      rows.push({
        key,
        state: 'different-line',
        note: 'The posted price or line differs. Action is shown for each save.',
        left: leftRow,
        right: rightRow,
        lacksEvidence,
        sideFlip,
      });
      return;
    }
    rows.push({
      key,
      state: 'comparable',
      note: sideFlip
        ? 'The saves picked opposite sides of the same number.'
        : leftRow.row.action === rightRow.row.action
          ? 'Same selection, line, and action.'
          : 'Same selection and line. The actions differ.',
      left: leftRow,
      right: rightRow,
      lacksEvidence,
      sideFlip,
    });
  };

  // Both maps are always walked. Legacy rows pair with each other, and a legacy
  // row without a partner on the other save is shown instead of dropped, even
  // when the other save is structured.
  const structuredKeys = new Set([...a.structured.keys(), ...b.structured.keys()]);
  for (const key of structuredKeys) take(key, a.structured.get(key), b.structured.get(key), 'structured');
  const legacyKeys = new Set([...a.legacy.keys(), ...b.legacy.keys()]);
  for (const key of legacyKeys) take(`legacy:${key}`, a.legacy.get(key), b.legacy.get(key), 'legacy');
  return rows;
}

/** Agreement counts over joined rows (R14). One-missing, different-line,
 *  different-evidence, ambiguous, and legacy rows stay out of the rate, and a
 *  pair that picked opposite sides counts as a disagreement. A row whose
 *  evidence hash was never recorded still compares: only two stored hashes
 *  that differ withhold a row, so a no-line annotation cannot blank the
 *  slate-wide rate. */
export function agreementOf(rows: JoinedRow[]): { comparable: number; agreed: number } {
  let comparable = 0;
  let agreed = 0;
  for (const row of rows) {
    if (row.state !== 'comparable') continue;
    const left = row.left?.row;
    const right = row.right?.row;
    // A comparable pair is always structured: legacy rows join as
    // incomparable, so the union members without `action` never get here.
    if (!left || !right || left.legacy || right.legacy) continue;
    comparable += 1;
    if (!row.sideFlip && left.action === right.action) agreed += 1;
  }
  return { comparable, agreed };
}

function mismatch(left: SlateDto, right: SlateDto) {
  const notes: string[] = [];
  if ((left.oddsDay ?? '') !== (right.oddsDay ?? '')) notes.push('The odds days differ.');
  if ((left.oddsSource ?? '') !== (right.oddsSource ?? '')) notes.push('The odds sources differ.');
  if ((left.model ?? '') !== (right.model ?? '')) notes.push('The models differ.');
  const leftScope = left.sports.map((sport) => sport.label).join(', ');
  const rightScope = right.sports.map((sport) => sport.label).join(', ');
  if (leftScope !== rightScope) notes.push('The saved sports differ.');
  return notes;
}

function rowsOf(slate: SlateDto): Indexed[] {
  const out: Indexed[] = [];
  for (const sport of slate.sports) {
    for (const league of sport.leagues) {
      for (const row of [...league.games.rows, ...league.props.rows]) {
        out.push({ row, sport: sport.label, league: league.label });
      }
    }
  }
  return out;
}

/**
 * Join on canonical event and selection ids.
 * Legacy rows join only when team, date, market, and line text are unique on each side.
 */
export function compareSlates(left: SlateDto, right: SlateDto, labels: { left: string; right: string }): CompareDto {
  const joined = joinRows(rowsOf(left), rowsOf(right));
  const { comparable, agreed } = agreementOf(joined);
  const differing = joined.filter((row) => row.state === 'different-evidence').length;
  const inputMismatch = mismatch(left, right);
  let reason: string | null = null;
  let rate: number | null = null;
  if (!comparable && differing)
    reason = `No rows were comparable: ${differing} row${differing === 1 ? '' : 's'} read different evidence, so agreement is not shown.`;
  else if (!comparable) reason = 'No rows were comparable, so agreement is not shown.';
  else rate = agreed / comparable;

  const rows = joined.map((row) => {
    const leftRow = row.left?.row;
    const rightRow = row.right?.row;
    return {
      key: row.key,
      state: row.state,
      note: row.note,
      agreed:
        row.state === 'comparable' &&
        !row.sideFlip &&
        leftRow != null &&
        rightRow != null &&
        !leftRow.legacy &&
        !rightRow.legacy &&
        leftRow.action === rightRow.action,
      left: row.left ? sideOf(row.left.row, row.left.sport, row.left.league) : null,
      right: row.right ? sideOf(row.right.row, row.right.sport, row.right.league) : null,
    };
  });

  return {
    left: {
      id: left.runId,
      label: labels.left,
      model: left.model,
      oddsDay: left.oddsDay,
      provenance: left.provenance,
      sport: null,
      league: null,
    },
    right: {
      id: right.runId,
      label: labels.right,
      model: right.model,
      oddsDay: right.oddsDay,
      provenance: right.provenance,
      sport: null,
      league: null,
    },
    inputMismatch,
    agreement: { comparable, agreed, rate, reason },
    rows,
  };
}
