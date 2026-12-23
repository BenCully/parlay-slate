// Window stats for one game. Football 4 hours, baseball 3, soccer 2.
import type { HourPoint } from './types.js';

export function windowHours(oddsKey: string): number {
  if (oddsKey.startsWith('americanfootball')) return 4;
  if (oddsKey.startsWith('baseball')) return 3;
  if (oddsKey.startsWith('soccer')) return 2;
  return 3;
}

export function hoursInWindow(hours: HourPoint[], kickoffMs: number, lengthHours: number): HourPoint[] {
  if (!Number.isFinite(kickoffMs)) return [];
  const start = Math.floor(kickoffMs / 3_600_000) * 3_600_000;
  const end = start + lengthHours * 3_600_000;
  return hours.filter((hour) => hour.timeMs >= start && hour.timeMs < end).sort((a, b) => a.timeMs - b.timeMs);
}

function finite(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function minOf(values: Array<number | null>) {
  const nums = values.filter(finite);
  return nums.length ? Math.min(...nums) : null;
}

function maxOf(values: Array<number | null>) {
  const nums = values.filter(finite);
  return nums.length ? Math.max(...nums) : null;
}

function sumOf(values: Array<number | null>) {
  const nums = values.filter(finite);
  return nums.length ? nums.reduce((total, value) => total + value, 0) : null;
}

/** Round so a tiny forecast refresh does not change the evidence sentence. */
export function roundStep(value: number | null, step: number): number | null {
  if (!finite(value)) return null;
  const rounded = Math.round(value / step) * step;
  const places = step < 1 ? Math.ceil(-Math.log10(step)) : 0;
  return Number(rounded.toFixed(places));
}

export type WindowValues = {
  tempF: number | null;
  tempFMin: number | null;
  tempFMax: number | null;
  feelsLikeFMin: number | null;
  feelsLikeFMax: number | null;
  windMphMax: number | null;
  gustMphMax: number | null;
  windDirDeg: number | null;
  precipInTotal: number | null;
  precipProbMax: number | null;
  snowInTotal: number | null;
  humidityPct: number | null;
  cloudCoverPct: number | null;
  conditions: string | null;
};

function skyLabel(code: number | null): string | null {
  if (code == null || !Number.isFinite(code)) return null;
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Cloudy';
  if (code === 45 || code === 48) return 'Fog';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'Rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow';
  if (code >= 95) return 'Thunderstorm';
  return 'Cloudy';
}

export function summarizeWindow(hours: HourPoint[]): WindowValues | null {
  if (!hours.length) return null;
  const first = hours[0];
  if (!first) return null;
  const windiest = hours.reduce((best, hour) => ((hour.windMph ?? -1) > (best.windMph ?? -1) ? hour : best), first);
  return {
    tempF: roundStep(first.tempF, 1),
    tempFMin: roundStep(minOf(hours.map((hour) => hour.tempF)), 1),
    tempFMax: roundStep(maxOf(hours.map((hour) => hour.tempF)), 1),
    feelsLikeFMin: roundStep(minOf(hours.map((hour) => hour.feelsF)), 1),
    feelsLikeFMax: roundStep(maxOf(hours.map((hour) => hour.feelsF)), 1),
    windMphMax: roundStep(maxOf(hours.map((hour) => hour.windMph)), 1),
    gustMphMax: roundStep(maxOf(hours.map((hour) => hour.gustMph)), 1),
    windDirDeg: finite(windiest.windDirDeg) ? Math.round(windiest.windDirDeg) : null,
    precipInTotal: roundStep(sumOf(hours.map((hour) => hour.precipIn)), 0.01),
    precipProbMax: roundStep(maxOf(hours.map((hour) => hour.precipProb)), 10),
    snowInTotal: roundStep(sumOf(hours.map((hour) => hour.snowIn)), 0.1),
    humidityPct: roundStep(first.humidityPct, 1),
    cloudCoverPct: roundStep(first.cloudPct, 1),
    conditions: skyLabel(first.code),
  };
}
