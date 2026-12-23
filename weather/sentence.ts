// One factual sentence. No advice ("favors the under" is not allowed).
import type { SavedWeatherGame } from '../shared/saved-slate.js';
import { compassWord } from '../shared/weather.js';

export const UNAVAILABLE_SENTENCE = 'Weather forecast unavailable for this game.';

function placeWord(oddsKey: string) {
  return oddsKey.startsWith('baseball') ? 'first pitch' : 'kickoff';
}

type SentenceGame = Pick<SavedWeatherGame, 'status' | 'venueName' | 'kind' | 'values'>;

function tempText(game: SentenceGame) {
  const values = game.values;
  if (!values) return null;
  const at = values.tempF;
  if (at == null) return null;
  const low = values.tempFMin;
  const high = values.tempFMax;
  if (low != null && high != null && Math.abs(high - low) >= 5 && (low !== at || high !== at)) {
    return `${at}°F (${low}–${high}°F)`;
  }
  return `${at}°F`;
}

function windText(game: SentenceGame) {
  const values = game.values;
  if (!values || values.windMphMax == null) return null;
  const from = compassWord(values.windDirDeg);
  const gust =
    values.gustMphMax != null && values.gustMphMax > values.windMphMax ? ` gusting to ${values.gustMphMax} mph` : '';
  const direction = from ? ` from the ${from}` : '';
  return `wind ${values.windMphMax} mph${direction}${gust}`;
}

/** The sentence appended to evidence, or null when weather does not apply. */
export function weatherSentence(game: SentenceGame, oddsKey: string) {
  if (game.status === 'not-applicable') return null;
  if (game.status !== 'used' || !game.values) return UNAVAILABLE_SENTENCE;
  const label = game.kind === 'archived' ? 'Archived weather' : 'Weather forecast';
  const where = game.venueName ? ` at ${game.venueName}` : '';
  const parts = [tempText(game), windText(game)].filter((part): part is string => Boolean(part));
  const chance = game.values.precipProbMax;
  parts.push(chance == null ? 'precipitation chance unavailable' : `precipitation chance ${chance}%`);
  const snow = game.values.snowInTotal;
  const baseball = oddsKey.startsWith('baseball');
  if (!baseball || (snow != null && snow > 0)) {
    parts.push(snow != null && snow > 0 ? `snow ${snow} in` : 'no snow expected');
  }
  if (baseball && game.values.humidityPct != null) parts.push(`humidity ${game.values.humidityPct}%`);
  if (!parts.length) return UNAVAILABLE_SENTENCE;
  return `${label} for ${placeWord(oddsKey)}${where}: ${parts.join(', ')}.`;
}
