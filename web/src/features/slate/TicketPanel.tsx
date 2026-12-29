import { useEffect, useRef, useState } from 'react';
import type { TicketDto } from '../../../../shared/contracts.js';
import { type TicketArtData, TicketEmblem } from '../../art/SportArt';
import { Button } from '../../components/Button';
import { CopyButton } from '../../components/CopyButton';
import { StateView } from '../../components/StateView';
import { fadeRise } from '../../motion/animate';
import { useMotion } from '../../motion/preferences';
import { ticketKickoff, ticketQuoteTime } from '../format';
import { CrestMark } from './Crest';
import { resolveCrest, useCrestVersion } from './crests';
import styles from './tickets.module.css';
import { useMinWidth } from './use-min-width';

/** Optional on the leg: older saves carry neither decision link nor phrase. */
type LegExtras = {
  decisionId?: string | null;
  phrase?: string | null;
  quoteAt?: string | null;
};

export function TicketPanel({
  tickets,
  league,
  sport,
  onLegOpen,
  onShowTakes,
}: {
  tickets: readonly TicketDto[];
  league: string;
  sport: string;
  onLegOpen?: (decisionId: string, trigger: HTMLButtonElement) => void;
  onShowTakes?: () => void;
}) {
  useCrestVersion();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // A search filter can hide the selected ticket; drop the stale id instead
  // of resurrecting it when the filter clears.
  useEffect(() => {
    if (selectedId != null && !tickets.some((ticket) => ticket.id === selectedId)) setSelectedId(null);
  }, [selectedId, tickets]);
  const selected = tickets.find((ticket) => ticket.id === selectedId) ?? tickets[0] ?? null;
  const cardRef = useRef<HTMLElement>(null);
  const { resolved, paused } = useMotion();
  const showEmblem = useMinWidth(900);

  // biome-ignore lint/correctness/useExhaustiveDependencies: selected id replays the card entrance when the selection changes
  useEffect(() => {
    if (cardRef.current) fadeRise(cardRef.current, resolved, 0, paused);
  }, [selected?.id, resolved, paused]);

  const legCountHeading =
    selected && !selected.legacy && selected.legs.length > 0 ? `${selected.legs.length}-leg ticket` : null;

  const emblem = showEmblem ? (
    <figure className={styles.emblemSlot} data-pane="" data-scene="">
      <TicketEmblem ticket={selected ? toArt(selected) : null} />
    </figure>
  ) : null;

  if (!selected) {
    return (
      <div className={styles.layout}>
        <StateView kind="empty" title={league ? `No tickets in ${league}` : 'No tickets in this slate'} heading="p">
          <p>
            A ticket is a moneyline parlay sized by the run's ticket gates, one leg per game. An empty list is a normal
            result.
          </p>
          {onShowTakes ? (
            <Button variant="ghost" onClick={onShowTakes}>
              See Take decisions on Games
            </Button>
          ) : null}
        </StateView>
        {emblem}
      </div>
    );
  }

  return (
    <div className={styles.layout}>
      <div>
        {tickets.length > 1 ? (
          <ul className={styles.picks}>
            {tickets.map((ticket) => (
              <li key={ticket.id}>
                <button
                  type="button"
                  className={styles.pick}
                  data-glass=""
                  aria-pressed={ticket.id === selected.id}
                  onClick={() => setSelectedId(ticket.id)}
                >
                  {ticket.summary || 'Saved ticket'}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <article ref={cardRef} className={styles.card} data-pane="">
          <h2>{legCountHeading ?? (selected.summary || 'Saved ticket')}</h2>
          {legCountHeading && selected.summary && selected.summary !== legCountHeading ? (
            <p>{selected.summary}</p>
          ) : null}
          {selected.legacy ? (
            <p>Stored ticket text. Legs were not recorded on this save, so none are shown.</p>
          ) : (
            <ol className={styles.legs}>
              {selected.legs.map((leg, index) => {
                const id = ticketLegId(selected.id, index);
                const extras = leg as typeof leg & LegExtras;
                const decisionId = extras.decisionId ?? null;
                const phrase = extras.phrase || null;
                const content = (
                  <>
                    <span className={styles.num}>Leg {index + 1}</span>
                    <span className={styles.teamLine}>
                      <CrestMark
                        crests={[
                          resolveCrest(leg.team, sport === 'Formula 1' ? null : league, leg.teamMark ?? null, {
                            formula: sport === 'Formula 1',
                          }),
                        ]}
                      />
                      <span className={styles.team}>{phrase ? `${leg.team} ${phrase}` : leg.team}</span>
                    </span>
                    <span>
                      {[leg.priceText, leg.book, ticketKickoff(leg), ticketQuoteTime(extras)]
                        .filter(Boolean)
                        .join(' · ') || 'Quote not recorded'}
                    </span>
                  </>
                );
                return (
                  <li key={id}>
                    {decisionId && onLegOpen ? (
                      <button
                        type="button"
                        id={legButtonId(id)}
                        className={styles.leg}
                        data-glass=""
                        aria-haspopup="dialog"
                        onClick={(event) => onLegOpen(decisionId, event.currentTarget)}
                      >
                        {content}
                      </button>
                    ) : (
                      <div className={`${styles.leg} ${styles.legStatic}`} data-glass="still">
                        {content}
                        {decisionId ? null : <span className={styles.legStaticNote}>No detailed pick recorded</span>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          <p>{combinedChanceLine(selected.marketProduct) ?? 'Market product was not recorded.'}</p>
          {fairCombinedLine(selected.fairProduct) ? <p>{fairCombinedLine(selected.fairProduct)}</p> : null}
          <p>{stakeLine(selected.decimalProduct) ?? 'Decimal product was not recorded.'}</p>
          {priceCheckLine(selected) ? <p>{priceCheckLine(selected)}</p> : null}
          {selected.assumptions.map((line) => (
            <p key={line}>{line}</p>
          ))}
          {selected.comment ? <p>{selected.comment}</p> : null}
          <CopyButton label="Copy ticket" text={ticketCopyText(selected)} />
        </article>
      </div>
      {emblem}
    </div>
  );
}

/** SLATE-04 verbatim card/copy lines, shared so the two cannot diverge. */
function combinedChanceLine(marketProduct: number | null): string | null {
  return marketProduct == null
    ? null
    : `Combined chance from the prices: ${Math.round(marketProduct * 100)}%. This is not the model's win chance.`;
}

function fairCombinedLine(fairProduct: number | null | undefined): string | null {
  if (fairProduct == null) return null;
  return `Fair combined chance ${(fairProduct * 100).toFixed(1)}% (no-vig). Assumes independent games.`;
}

function stakeLine(decimalProduct: number | null): string | null {
  return decimalProduct == null
    ? null
    : `At these prices you'd get about ${decimalProduct.toFixed(2)}× your stake if every leg wins. Your book's parlay price may differ.`;
}

/** Posted decimal product against the no-vig fair price. Same sentence on the card and in the copy. */
function priceCheckLine(ticket: TicketDto): string | null {
  const { decimalProduct, fairDecimal, payoutVsFairPct } = ticket;
  if (
    decimalProduct == null ||
    !Number.isFinite(decimalProduct) ||
    fairDecimal == null ||
    !Number.isFinite(fairDecimal) ||
    payoutVsFairPct == null ||
    !Number.isFinite(payoutVsFairPct)
  ) {
    return null;
  }
  const pct = (payoutVsFairPct * 100).toFixed(1);
  const signed = pct.startsWith('-') ? `−${pct.slice(1)}` : `+${pct}`;
  return `Pays ${decimalProduct.toFixed(2)}x; fair ${fairDecimal.toFixed(2)}x (${signed}%). Assumes independent games.`;
}

/**
 * Share text for one ticket (SLATE-06): summary, one line per leg, the
 * combined chance from the posted prices, the stake line at those prices,
 * the payout versus the fair price when both numbers are finite,
 * assumptions, then the comment.
 * Legacy tickets recorded no legs, so their copy stays summary +
 * assumptions + comment — no legs are invented. The DTO leg carries priceText only
 * (shared/contracts.ts TicketSchema); there is no numeric price to fall
 * back to, priceText already being the formatted American price.
 */
function ticketCopyText(ticket: TicketDto): string {
  if (ticket.legacy) {
    return [ticket.summary, ...ticket.assumptions, ...(ticket.comment ? [ticket.comment] : [])].join('\n');
  }
  const lines: string[] = [];
  if (ticket.summary) lines.push(ticket.summary);
  ticket.legs.forEach((leg, index) => {
    const extras = leg as typeof leg & LegExtras;
    const label = extras.phrase ? `${leg.team} ${extras.phrase}` : leg.team;
    const lead = leg.priceText ? `${label} ${leg.priceText}` : label;
    const tail = [leg.book, ticketKickoff(leg), ticketQuoteTime(extras)].filter(Boolean).join(' · ');
    lines.push(`Leg ${index + 1}: ${tail ? `${lead} · ${tail}` : lead}`);
  });
  const combined = combinedChanceLine(ticket.marketProduct);
  if (combined) lines.push(combined);
  const fair = fairCombinedLine(ticket.fairProduct);
  if (fair) lines.push(fair);
  const stake = stakeLine(ticket.decimalProduct);
  if (stake) lines.push(stake);
  const priceCheck = priceCheckLine(ticket);
  if (priceCheck) lines.push(priceCheck);
  lines.push(...ticket.assumptions);
  if (ticket.comment) lines.push(ticket.comment);
  return lines.join('\n');
}

function toArt(ticket: TicketDto): TicketArtData {
  return {
    legacy: ticket.legacy,
    legs: ticket.legacy ? [] : ticket.legs.map((_leg, index) => ({ number: index + 1 })),
  };
}

function ticketLegId(ticketId: string, index: number) {
  return `${ticketId}:${index}`;
}

function legButtonId(legId: string) {
  return `ticket-leg-${legId}`;
}
