import type { DataPaths } from '../core/paths.js';
import { openReview } from './import.js';
import { headlineScore, type MetricLeg } from './metrics.js';
import { createEspnProvider } from './outcomes/espn.js';
import { fetchOutcomes } from './service.js';

/** CLI handlers for fetch, report, and playbook. Playbook is replaced once lessons exist. */
export async function runReviewCommand(
  command: 'fetch' | 'report' | 'playbook',
  flags: Map<string, string>,
  paths: DataPaths,
) {
  if (command === 'playbook') {
    const { writePlaybook } = await import('./playbook.js');
    const file = await writePlaybook(paths, flags.get('out') ?? null);
    console.log(file);
    return;
  }
  const db = openReview(paths);
  if (!db) throw new Error('Review storage is unavailable.');
  if (command === 'fetch') {
    const result = await fetchOutcomes(db, createEspnProvider(), {
      runId: flags.get('run') ?? null,
      since: flags.get('since') ? `${flags.get('since')}T00:00:00Z` : null,
    });
    console.log(
      `checked ${result.checked} / settled ${result.settled} / pending ${result.stillPending} / unmatched ${result.unmatched}`,
    );
    for (const error of result.errors) console.error(error);
    return;
  }
  const rows = db.all<{
    run_id: string;
    wins: number;
    losses: number;
    pushes: number;
    voids: number;
    net_units: number;
    shadow_wins: number;
    shadow_losses: number;
    parlay_wins: number;
    parlay_losses: number;
  }>(
    'SELECT run_id, wins, losses, pushes, voids, net_units, shadow_wins, shadow_losses, parlay_wins, parlay_losses FROM v_run_scorecard ORDER BY saved_at DESC',
  );
  const legs = db.all<MetricLeg>(
    `SELECT o.result AS result, l.action AS action, l.american_price AS american, l.fair_prob AS fairProb,
            l.fair_method AS fairMethod, l.implied_prob AS impliedProb, l.model_prob AS modelProb
     FROM predicted_legs l
     JOIN leg_outcomes o ON o.leg_id = l.leg_id
     JOIN runs r ON r.run_id = l.run_id
     WHERE l.gradeable = 1 AND o.result IN ('win','loss','push','void')
       AND (? IS NULL OR r.model = ?)
       AND (? IS NULL OR r.slate_day >= ?)
       AND (? IS NULL OR r.slate_day <= ?)
       AND (? IS NULL OR l.sport = ?)`,
    [
      flags.get('model') ?? null,
      flags.get('model') ?? null,
      flags.get('from') ?? null,
      flags.get('from') ?? null,
      flags.get('to') ?? null,
      flags.get('to') ?? null,
      flags.get('sport') ?? null,
      flags.get('sport') ?? null,
    ],
  );
  const score = headlineScore(legs);
  console.log(
    `Take legs ${score.wins}-${score.losses}-${score.pushes}-${score.voids} hit ${score.hitRate == null ? 'n/a' : `${(score.hitRate * 100).toFixed(1)}%`} net ${score.netUnits.toFixed(2)}u`,
  );
  console.log(`Brier model ${score.brierModel?.toFixed(4) ?? 'n/a'} market ${score.brierMarket?.toFixed(4) ?? 'n/a'}`);
  for (const row of rows) {
    console.log(
      `${row.run_id} picks ${row.wins}-${row.losses}-${row.pushes}-${row.voids} shadow ${row.shadow_wins}-${row.shadow_losses} ${Number(row.net_units).toFixed(2)}u parlays ${row.parlay_wins}-${row.parlay_losses}`,
    );
  }
}
