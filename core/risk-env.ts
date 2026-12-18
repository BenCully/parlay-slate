// The only file that reads PARLAY_RISK_DEFAULT or PARLAY_RISK_MAX.
import { RISK_DEFAULT, RISK_MAX, RISK_MIN, RiskBoundsError } from '../shared/risk.js';

function envRisk(raw: string | undefined, fallback: number, name: string): number {
  if (raw == null || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < RISK_MIN || n > RISK_MAX) {
    throw new RiskBoundsError(`${name} must be a whole number from ${RISK_MIN} to ${RISK_MAX}.`);
  }
  return n;
}

export function riskCeiling(env: NodeJS.ProcessEnv = process.env): number {
  return envRisk(env.PARLAY_RISK_MAX, RISK_MAX, 'PARLAY_RISK_MAX');
}

export function defaultRisk(env: NodeJS.ProcessEnv = process.env): number {
  return Math.min(envRisk(env.PARLAY_RISK_DEFAULT, RISK_DEFAULT, 'PARLAY_RISK_DEFAULT'), riskCeiling(env));
}

export function assertRiskAllowed(r: number, env: NodeJS.ProcessEnv = process.env): number {
  if (!Number.isInteger(r) || r < RISK_MIN || r > RISK_MAX) {
    throw new RiskBoundsError(`Risk ${r} must be a whole number from ${RISK_MIN} to ${RISK_MAX}.`);
  }
  const max = riskCeiling(env);
  if (r > max) throw new RiskBoundsError(`Risk ${r} is above the limit of ${max} on this server.`);
  return r;
}
