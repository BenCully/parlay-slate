// Weather reads for one game. Facts only: the sentence is evidence, and the
// gates in shared/risk.ts are not involved.

type Roof = 'open' | 'dome' | 'retractable';

export type VenueEntry = {
  name: string;
  lat: number;
  lon: number;
  roof: Roof;
  /** IANA zone, used to print sunset in venue local time. */
  tz: string;
  /** ISO-ish country. US selects the NWS fallback; anything else uses MET Norway. */
  country: string;
};

export type HourPoint = {
  timeMs: number;
  tempF: number | null;
  feelsF: number | null;
  windMph: number | null;
  gustMph: number | null;
  windDirDeg: number | null;
  precipIn: number | null;
  precipProb: number | null;
  snowIn: number | null;
  humidityPct: number | null;
  cloudPct: number | null;
  code: number | null;
};

export type ForecastKind = 'forecast' | 'archived';

export type ForecastRead = {
  provider: 'open-meteo' | 'nws' | 'met-norway';
  kind: ForecastKind;
  fetchedAt: string;
  timezone: string | null;
  hours: HourPoint[];
  /** Sunset instants as UTC ISO strings. */
  sunsets: string[];
};

export type WeatherGameRef = {
  eventId: string;
  home: string;
  away: string;
  commence: string;
};
