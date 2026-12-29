import type { SavedWeather, SavedWeatherGame } from '../../../../shared/saved-slate.js';
import { weatherHeaderText, weatherSummary } from '../../../../shared/weather.js';
import { Badge, type BadgeTone } from '../../components/Badge';
import { trackUsage } from '../../telemetry/usage';
import styles from './slate.module.css';

const TONE: Record<string, BadgeTone> = {
  used: 'take',
  partial: 'lean',
  unavailable: 'lean',
  'indoor-only': 'neutral',
};

function tile(label: string, value: string) {
  return (
    <div className={styles.wxTile} key={label}>
      <div className={styles.wxKey}>{label}</div>
      <div className={styles.wxValue}>{value}</div>
    </div>
  );
}

function textOr(value: string | number | null | undefined, suffix = '') {
  if (value == null || value === '') return 'Not recorded';
  return `${value}${suffix}`;
}

export function weatherTone(state: string): BadgeTone {
  return TONE[state] ?? 'neutral';
}

export function WeatherBadge({ weather }: { weather: SavedWeather }) {
  const summary = weatherSummary(weather);
  if (!summary) return null;
  return (
    <Badge tone={weatherTone(summary.state)} size="sm">
      <span title={summary.detail ?? undefined}>{summary.label}</span>
    </Badge>
  );
}

/** Full weather for one game, in the bet details and under a matchup header. */
export function WeatherAtGame({ game, off }: { game: SavedWeatherGame | undefined; off: boolean }) {
  if (off) {
    return (
      <section className={styles.wxSection} aria-label="Weather at the game">
        <h3 className={styles.sectionTitle}>Weather at the game</h3>
        <p className={styles.wxNote}>Weather off</p>
      </section>
    );
  }
  if (!game || game.status === 'unavailable') {
    return (
      <section className={styles.wxSection} aria-label="Weather at the game">
        <h3 className={styles.sectionTitle}>Weather at the game</h3>
        <p className={styles.wxNote}>Weather unavailable</p>
      </section>
    );
  }
  if (game.status === 'not-applicable') {
    return (
      <section className={styles.wxSection} aria-label="Weather at the game">
        <h3 className={styles.sectionTitle}>Weather at the game</h3>
        <p className={styles.wxNote}>Indoor</p>
      </section>
    );
  }
  const values = game.values;
  const headerWind = weatherHeaderText(game);
  const windPart = headerWind
    .split(' · ')
    .find((part) => part.startsWith('Wind '))
    ?.replace(/^Wind /, '');
  const sunset =
    values?.sunset == null
      ? 'Not recorded'
      : values.sunsetDuringGame
        ? `${values.sunset} · during the game`
        : values.sunset;
  const precip =
    values?.precipInTotal == null
      ? 'Not recorded'
      : values.snowInTotal != null && values.snowInTotal > 0
        ? `${values.precipInTotal} in · snow ${values.snowInTotal} in`
        : `${values.precipInTotal} in`;
  return (
    <section className={styles.wxSection} aria-label="Weather at the game">
      <h3 className={styles.sectionTitle}>Weather at the game</h3>
      <p className={styles.wxNote}>
        {game.venueName ?? 'Venue not recorded'}
        {game.kind === 'archived' ? ' · Archived' : ' · Forecast'}
        {game.provider ? ` · ${providerName(game.provider)}` : ''}
      </p>
      <div className={styles.wxGrid}>
        {tile('Temperature', textOr(values?.tempF, '°F'))}
        {tile('Wind', windPart ?? 'Not recorded')}
        {tile('Precip chance', values?.precipProbMax == null ? 'Not recorded' : `${values.precipProbMax}%`)}
        {tile('Sunset', sunset)}
        {tile('Gusts', textOr(values?.gustMphMax, ' mph'))}
        {tile('Feels like', feelsLike(values?.feelsLikeFMin, values?.feelsLikeFMax))}
        {tile('Precipitation', precip)}
        {tile('Sky', values?.conditions ?? 'Not recorded')}
        {values?.humidityPct != null ? tile('Humidity', `${values.humidityPct}%`) : null}
        {values?.cloudCoverPct != null ? tile('Cloud cover', `${values.cloudCoverPct}%`) : null}
      </div>
      {game.provider === 'open-meteo' ? <OpenMeteoCredit /> : null}
    </section>
  );
}

function feelsLike(low: number | null | undefined, high: number | null | undefined) {
  if (low == null && high == null) return 'Not recorded';
  if (low != null && high != null && low !== high) return `${low}–${high}°F`;
  return `${low ?? high}°F`;
}

function providerName(provider: NonNullable<SavedWeatherGame['provider']>) {
  if (provider === 'nws') return 'National Weather Service';
  if (provider === 'met-norway') return 'MET Norway';
  return 'Open-Meteo';
}

/** CC BY 4.0 credit. Open-Meteo requires this link next to their data. */
function OpenMeteoCredit() {
  return (
    <p className={styles.wxCredit}>
      <a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>
      {' · '}
      <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
      {' · Summarized for the game window.'}
    </p>
  );
}

export function WeatherPanel({ weather }: { weather: SavedWeather }) {
  const providers = new Set(weather.games.map((game) => game.provider).filter(Boolean));
  const fallback = providers.has('nws') || providers.has('met-norway');
  return (
    <div className={styles.wxCreditBlock}>
      {providers.has('open-meteo') ? <OpenMeteoCredit /> : null}
      <details
        className={styles.wxPanel}
        onToggle={(event) => {
          if (event.currentTarget.open) trackUsage('weather_panel_opened', { place: 'detail' });
        }}
      >
        <summary>Weather for this run</summary>
        <ul className={styles.wxList}>
          {weather.games.map((game) => (
            <li key={game.eventId}>
              <span className={styles.wxListName}>{game.venueName ?? game.league}</span>
              <span>{weatherHeaderText(game)}</span>
            </li>
          ))}
        </ul>
        {fallback ? (
          <p className={styles.wxCredit}>
            {providers.has('nws') ? <a href="https://www.weather.gov/">National Weather Service</a> : null}
            {providers.has('nws') && providers.has('met-norway') ? ' · ' : null}
            {providers.has('met-norway') ? <a href="https://api.met.no/">MET Norway</a> : null}
          </p>
        ) : null}
      </details>
    </div>
  );
}

export function gameWeather(games: readonly SavedWeatherGame[] | undefined, eventId: string | undefined) {
  if (!games || !eventId) return undefined;
  return games.find((game) => game.eventId === eventId);
}
