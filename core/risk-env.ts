// The only file that reads PARLAY_RISK_DEFAULT or PARLAY_RISK_MAX.
import { RISK_DEFAULT, RISK_MAX, RiskBoundsError, clampRisk } from '../shared/risk.js';

export function riskCeiling(env: NodeJS.ProcessEnv = process.env): number {
  return clampRisk(env.PARLAY_RISK_MAX ?? RISK_MAX);
}

export function defaultRisk(env: NodeJS.ProcessEnv = process.env): number {
  return Math.min(clampRisk(env.PARLAY_RISK_DEFAULT ?? RISK_DEFAULT), riskCeiling(env));
}

export function assertRiskAllowed(r: number, env: NodeJS.ProcessEnv = process.env): number {
  const max = riskCeiling(env);
  if (r > max) throw new RiskBoundsError(`Risk ${r} is above the limit of ${max} on this server.`);
  return r;
}
