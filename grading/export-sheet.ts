// Ticket-sheet export (R25) from structured decisions and tickets. Nothing
// here parses Slip strings: ids, quotes, points and products are copied from
// the recorded fields, so an export round-trips the save exactly.
import { implied } from '../shared/parlay-math.js';
import type { CollectedDecision, CollectedSlate } from './collect.js';

export type ExportMeta = {
  day: string;
  model: string;
  savedAt?: string | null;
};

const CSV_HEADERS = [
  'id',
  'sport',
  'league',
  'eventId',
  'matchup',
  'team',
  'opponent',
  'player',
  'side',
  'market',
  'marketKey',
  'point',
  'book',
  'americanPrice',
  'decimalPrice',
  'implied',
  'kickoff',
  'quoteAt',
  'quoteAgeMsAtSave',
  'confidence',
  'verdict',
  'action',
  'slip',
  'reason',
  'inputHash',
  'provider',
  'promptVersion',
  'derivedFrom',
] as const;

function decimalOf(american: number | null): number | null {
  if (american == null || !Number.isFinite(american) || american === 0) return null;
  const decimal = american < 0 ? 1 + 100 / -american : 1 + american / 100;
  return decimal > 1 ? decimal : null;
}

function priceText(american: number | null): string {
  if (american == null || !Number.isFinite(american)) return '';
  return `${american > 0 ? '+' : ''}${american}`;
}

function mdCell(value: unknown): string {
  if (value == null || value === '') return '';
  return String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function numCell(value: number | null, digits = 4): string {
  return value == null || !Number.isFinite(value) ? '' : String(Number(value.toFixed(digits)));
}

/** Quote age (ms between the quote read and the save), or '' when either time is missing. */
export function quoteAgeMsAtSave(decision: CollectedDecision, savedAt: string | null | undefined): string {
  if (!decision.quoteAt || !savedAt) return '';
  const quote = Date.parse(decision.quoteAt);
  const saved = Date.parse(savedAt);
  if (!Number.isFinite(quote) || !Number.isFinite(saved)) return '';
  return String(saved - quote);
}

function csvCell(value: string | number | null): string {
  if (value == null) return '';
  let text = typeof value === 'number' ? String(value) : value;
  // Formula-injection guard for text cells only; a negative price is data.
  if (typeof value === 'string' && /^[=+\-@]/.test(text) && !/^-\d/.test(text)) text = `'${text}`;
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

/** One CSV row per structured decision, every exported field in a fixed order. */
export function buildCsvExport(collected: CollectedSlate, meta: ExportMeta): string {
  const lines = [CSV_HEADERS.join(',')];
  for (const decision of collected.decisions) {
    const impliedValue = decision.implied ?? (decision.americanPrice != null ? implied(decision.americanPrice) : null);
    const row: Record<string, string | number | null> = {
      id: decision.id,
      sport: decision.sport ?? decision.sportLabel,
      league: decision.league ?? decision.leagueLabel,
      eventId: decision.eventId,
      matchup: decision.matchup || `${decision.team} vs ${decision.opponent}`,
      team: decision.team,
      opponent: decision.opponent,
      player: decision.player,
      side: decision.side ?? null,
      market: decision.market,
      marketKey: decision.marketKey ?? null,
      point: decision.point ?? null,
      book: decision.book,
      americanPrice: decision.americanPrice,
      decimalPrice: (() => {
        const decimal = decimalOf(decision.americanPrice);
        return decimal != null ? Number(decimal.toFixed(6)) : null;
      })(),
      implied: impliedValue != null ? Number(impliedValue.toFixed(6)) : null,
      kickoff: decision.kickoff,
      quoteAt: decision.quoteAt,
      quoteAgeMsAtSave: quoteAgeMsAtSave(decision, meta.savedAt) || null,
      confidence: decision.confidence,
      verdict: decision.verdict,
      action: decision.action,
      slip: decision.slip,
      reason: decision.comment,
      inputHash: decision.inputHash,
      provider: decision.provider,
      promptVersion: decision.promptVersion,
      derivedFrom: decision.derivedFrom,
    };
    lines.push(CSV_HEADERS.map((header) => csvCell(row[header] ?? null)).join(','));
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Markdown sheet: a section per sport, Take rows first, then that sport's
 * tickets with their market product and decimal product labeled exactly as
 * the saved ticket record describes them.
 */
export function buildMarkdownExport(collected: CollectedSlate, meta: ExportMeta): string {
  const lines: string[] = [];
  lines.push(`# ${meta.day} - ${meta.model}`);
  lines.push('');
  const sports = [...new Set(collected.decisions.map((decision) => decision.sportLabel))];
  const ticketSports = collected.tickets.map((ticket) => ticket.sportLabel);
  for (const sport of [...sports, ...ticketSports.filter((label) => !sports.includes(label))]) {
    lines.push(`## ${sport}`);
    lines.push('');
    const leagues = [
      ...new Set([
        ...collected.decisions.filter((d) => d.sportLabel === sport).map((d) => d.leagueLabel ?? ''),
        ...collected.tickets.filter((t) => t.sportLabel === sport).map((t) => t.leagueLabel ?? ''),
      ]),
    ];
    for (const league of leagues) {
      if (league) lines.push(`### ${league}`);
      const takes = collected.decisions.filter(
        (decision) =>
          decision.sportLabel === sport &&
          (decision.leagueLabel ?? '') === league &&
          decision.slip.trim().toLowerCase().startsWith('take'),
      );
      lines.push('| Matchup | Team | Market | Point | Price | Book | Confidence |');
      lines.push('| --- | --- | --- | --- | --- | --- | --- |');
      for (const decision of takes) {
        lines.push(
          `| ${mdCell(decision.matchup || `${decision.team} vs ${decision.opponent}`)} | ${mdCell(decision.side ?? decision.team)} | ${mdCell(decision.market)} | ${mdCell(decision.point ?? '')} | ${mdCell(priceText(decision.americanPrice))} | ${mdCell(decision.book ?? '')} | ${mdCell(numCell(decision.confidence, 2))} |`,
        );
      }
      if (!takes.length) lines.push('| _No Take rows_ | | | | | | |');
      lines.push('');
      const tickets = collected.tickets.filter(
        (ticket) => ticket.sportLabel === sport && (ticket.leagueLabel ?? '') === league,
      );
      for (const { ticket } of tickets) {
        const legs = ticket.legs
          .map((leg) => `${leg.team}${leg.phrase ? ` ${leg.phrase}` : ''} ${priceText(leg.americanPrice)}`.trim())
          .join(' + ');
        lines.push(`- Ticket: ${legs}`);
        lines.push(
          `  - Market product: ${numCell(ticket.marketProduct, 6)} (product of vig-included market probabilities, as recorded; not a calibrated hit probability)`,
        );
        lines.push(
          `  - Decimal product: ${numCell(ticket.decimalProduct, 4)} (product of the legs' decimal prices, as recorded; not a sportsbook parlay quote)`,
        );
        for (const assumption of ticket.assumptions) lines.push(`  - Assumption: ${assumption}`);
        if (ticket.comment) lines.push(`  - Comment: ${ticket.comment}`);
      }
      if (tickets.length) lines.push('');
    }
  }
  return `${lines.join('\n')}\n`;
}
