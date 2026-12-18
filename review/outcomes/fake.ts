import type { PlayerStatLine } from '../prop-stats.js';
import type { EventResult, OutcomeProvider } from './provider.js';

export function createFakeProvider(
  options: {
    events?: EventResult[];
    box?: Record<string, PlayerStatLine[]>;
    onScoreboard?: () => void;
    onBox?: () => void;
  } = {},
): OutcomeProvider {
  return {
    id: 'fake',
    async scoreboard(oddsKey, day) {
      options.onScoreboard?.();
      const stamp = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
      return (options.events ?? []).filter(
        (event) => event.oddsKey === oddsKey && event.startAt.slice(0, 10) === stamp,
      );
    },
    async boxScore(_oddsKey, espnEventId) {
      options.onBox?.();
      return options.box?.[espnEventId] ?? null;
    },
  };
}
