import { useEffect, useRef, useState } from 'react';
import type { TicketDto } from '../../../../shared/contracts.js';
import { CopyButton } from '../../components/CopyButton';
import { EmptyState } from '../../components/EmptyState';
import { fadeRise } from '../../motion/animate';
import { useMotion } from '../../motion/preferences';
import { SceneHost } from '../../three/SceneHost';
import { ticketLegId, type SceneHostProps, type TicketSceneData } from '../../three/contract';
import { ticketKickoff } from '../format';
import { CrestMark } from './Crest';
import { resolveCrest } from './crests';
import styles from './tickets.module.css';

export function TicketPanel({
  tickets,
  scene,
  league,
  sport,
}: {
  tickets: readonly TicketDto[];
  scene: Omit<SceneHostProps, 'mode' | 'ticket' | 'selectedLegId' | 'onSelectLeg'>;
  league: string;
  sport: string;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedLegId, setSelectedLegId] = useState<string | null>(null);
  const selected = tickets.find((ticket) => ticket.id === selectedId) ?? tickets[0] ?? null;
  const cardRef = useRef<HTMLElement>(null);
  const { resolved } = useMotion();

  useEffect(() => {
    setSelectedLegId(null);
  }, [selected?.id]);

  useEffect(() => {
    if (cardRef.current) fadeRise(cardRef.current, resolved);
  }, [selected?.id, resolved]);

  if (!selected) {
    return (
      <div className={styles.layout}>
        <EmptyState title="No tickets in this slate" heading="p">
          <p>A ticket is two or three moneyline legs that already cleared the gates, one leg per game. An empty list is a normal result.</p>
        </EmptyState>
        <div className={scene.presentation === 'collapsed' ? styles.sceneSlotCollapsed : styles.sceneSlot}>
          <SceneHost {...scene} mode="empty" ticket={null} selectedLegId={null} />
        </div>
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
          <h2>{selected.summary || 'Saved ticket'}</h2>
          {selected.legacy ? (
            <p>Stored ticket text. Legs were not recorded on this save, so none are shown.</p>
          ) : (
            <ol className={styles.legs}>
              {selected.legs.map((leg, index) => {
                const id = ticketLegId(selected.id, index);
                return (
                  <li key={id}>
                    <button
                      type="button"
                      id={legButtonId(id)}
                      className={styles.leg}
                      data-glass=""
                      aria-pressed={selectedLegId === id}
                      onClick={() => setSelectedLegId(id)}
                    >
                      <span className={styles.num}>Leg {index + 1}</span>
                      <span className={styles.teamLine}>
                        <CrestMark crests={[resolveCrest(leg.team, sport === 'Formula 1' ? null : league, leg.teamMark ?? null, { formula: sport === 'Formula 1' })]} />
                        <span className={styles.team}>{leg.team}</span>
                      </span>
                      <span>{[leg.priceText, leg.book, ticketKickoff(leg)].filter(Boolean).join(' · ') || 'Quote not recorded'}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          <p>{selected.marketProduct == null ? 'Market product was not recorded.' : `Market product ${(selected.marketProduct * 100).toFixed(1)}%. Not a calibrated hit probability.`}</p>
          <p>{selected.decimalProduct == null ? 'Decimal product was not recorded.' : `Quoted decimal product ${selected.decimalProduct.toFixed(2)}x. Not a sportsbook parlay price.`}</p>
          {selected.assumptions.map((line) => <p key={line}>{line}</p>)}
          {selected.comment ? <p>{selected.comment}</p> : null}
          <CopyButton text={[selected.summary, ...selected.assumptions].join('\n')} />
        </article>
      </div>
      <div className={scene.presentation === 'collapsed' ? styles.sceneSlotCollapsed : styles.sceneSlot}>
        <SceneHost
          {...scene}
          mode="ticket"
          ticket={toScene(selected)}
          selectedLegId={selectedLegId}
          onSelectLeg={(legId) => {
            setSelectedLegId(legId);
            document.getElementById(legButtonId(legId))?.focus();
          }}
        />
      </div>
    </div>
  );
}

function toScene(ticket: TicketDto): TicketSceneData {
  return {
    id: ticket.id,
    legacy: ticket.legacy,
    legs: ticket.legacy ? [] : ticket.legs.map((leg, index) => ({
      id: ticketLegId(ticket.id, index),
      label: leg.team,
      number: index + 1,
    })),
  };
}

function legButtonId(legId: string) {
  return `ticket-leg-${legId}`;
}
