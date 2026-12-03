import type { CompareDto, RowDto, SlateDto } from './contracts.js';
import { decisionKey, legacyKey } from './legacy.js';

type Side = NonNullable<CompareDto['rows'][number]['left']>;
type Indexed = { row: RowDto; sport: string; league: string };

function sideOf(row: RowDto, sport: string, league: string): Side {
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

function indexRows(slate: SlateDto) {
  const structured = new Map<string, Indexed[]>();
  const legacy = new Map<string, Indexed[]>();
  for (const sport of slate.sports) {
    for (const league of sport.leagues) {
      for (const row of [...league.games.rows, ...league.props.rows]) {
        const indexed = { row, sport: sport.label, league: league.label };
        if (row.legacy) pushMap(legacy, legacyKey(row), indexed);
        else {
          const key = decisionKey(row);
          if (key) pushMap(structured, key, indexed);
        }
      }
    }
  }
  return { structured, legacy };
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

/**
 * Join on canonical event and selection ids.
 * Legacy rows join only when team, date, market, and line text are unique on each side.
 */
export function compareSlates(left: SlateDto, right: SlateDto, labels: { left: string; right: string }): CompareDto {
  const a = indexRows(left);
  const b = indexRows(right);
  const rows: CompareDto['rows'] = [];
  const seen = new Set<string>();
  let comparable = 0;
  let agreed = 0;
  let evidenceMissing = false;

  const take = (key: string, leftRows: Indexed[] | undefined, rightRows: Indexed[] | undefined, kind: 'structured' | 'legacy') => {
    seen.add(key);
    const leftAmbiguous = (leftRows?.length ?? 0) > 1;
    const rightAmbiguous = (rightRows?.length ?? 0) > 1;
    if (leftAmbiguous || rightAmbiguous) {
      rows.push({
        key,
        state: 'ambiguous',
        note: 'More than one saved row shares this identity, so they are not matched.',
        left: leftRows?.[0] ? sideOf(leftRows[0].row, leftRows[0].sport, leftRows[0].league) : null,
        right: rightRows?.[0] ? sideOf(rightRows[0].row, rightRows[0].sport, rightRows[0].league) : null,
      });
      return;
    }
    const leftRow = leftRows?.[0];
    const rightRow = rightRows?.[0];
    if (!leftRow || !rightRow) {
      rows.push({
        key,
        state: 'one-missing',
        note: leftRow ? 'Only the left save has this row.' : 'Only the right save has this row.',
        left: leftRow ? sideOf(leftRow.row, leftRow.sport, leftRow.league) : null,
        right: rightRow ? sideOf(rightRow.row, rightRow.sport, rightRow.league) : null,
      });
      return;
    }
    if (kind === 'legacy' || leftRow.row.legacy || rightRow.row.legacy) {
      rows.push({
        key,
        state: 'incomparable',
        note: 'Legacy text cannot be compared as the same decision. The stored cells are shown side by side.',
        left: sideOf(leftRow.row, leftRow.sport, leftRow.league),
        right: sideOf(rightRow.row, rightRow.sport, rightRow.league),
      });
      return;
    }
    if (!leftRow.row.evidenceHash || !rightRow.row.evidenceHash) evidenceMissing = true;
    if (leftRow.row.evidenceHash && rightRow.row.evidenceHash && leftRow.row.evidenceHash !== rightRow.row.evidenceHash) {
      rows.push({
        key,
        state: 'different-evidence',
        note: 'The stored evidence differs, so this row is left out of agreement.',
        left: sideOf(leftRow.row, leftRow.sport, leftRow.league),
        right: sideOf(rightRow.row, rightRow.sport, rightRow.league),
      });
      return;
    }
    const lineDiffers = leftRow.row.priceText !== rightRow.row.priceText || leftRow.row.point !== rightRow.row.point || leftRow.row.side !== rightRow.row.side;
    if (lineDiffers) {
      rows.push({
        key,
        state: 'different-line',
        note: 'The posted price or line differs. Action is shown for each save.',
        left: sideOf(leftRow.row, leftRow.sport, leftRow.league),
        right: sideOf(rightRow.row, rightRow.sport, rightRow.league),
      });
      return;
    }
    const sameAction = leftRow.row.action === rightRow.row.action;
    comparable += 1;
    if (sameAction) agreed += 1;
    rows.push({
      key,
      state: 'comparable',
      note: sameAction ? 'Same selection, line, and action.' : 'Same selection and line. The actions differ.',
      left: sideOf(leftRow.row, leftRow.sport, leftRow.league),
      right: sideOf(rightRow.row, rightRow.sport, rightRow.league),
    });
  };

  // Both maps are always walked. Legacy rows pair with each other, and a legacy
  // row without a partner on the other save is shown instead of dropped, even
  // when the other save is structured.
  const structuredKeys = new Set([...a.structured.keys(), ...b.structured.keys()]);
  for (const key of structuredKeys) take(key, a.structured.get(key), b.structured.get(key), 'structured');
  const legacyKeys = new Set([...a.legacy.keys(), ...b.legacy.keys()]);
  for (const key of legacyKeys) take(`legacy:${key}`, a.legacy.get(key), b.legacy.get(key), 'legacy');

  const inputMismatch = mismatch(left, right);
  let reason: string | null = null;
  let rate: number | null = null;
  if (evidenceMissing) reason = 'Evidence identity was not recorded on every compared row, so agreement is not shown.';
  else if (!comparable) reason = 'No rows were comparable, so agreement is not shown.';
  else rate = agreed / comparable;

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
    agreement: { comparable: evidenceMissing ? 0 : comparable, agreed: evidenceMissing ? 0 : agreed, rate: evidenceMissing ? null : rate, reason },
    rows,
  };
}
