import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { diagnose, type DiagnosticInput, type DiagnosticLeg, type DiagnosticParlay, type DiagnosticTagId } from '../review/diagnostics.js';

const leg = (partial: Partial<DiagnosticLeg> & Pick<DiagnosticLeg, 'legId'>): DiagnosticLeg => ({
  action: 'take',
  result: 'loss',
  confidence: 0.9,
  implied: 0.8,
  fairProb: 0.75,
  ...partial,
});

test('each diagnostic tag fires on its fixture and not on the near miss', () => {
  const cases: { tag: DiagnosticTagId; fire: DiagnosticInput; quiet: DiagnosticInput }[] = [
    {
      tag: 'overconfident_favorite',
      fire: { legs: [leg({ legId: 'a', confidence: 0.85, implied: 0.7 })] },
      quiet: { legs: [leg({ legId: 'a', confidence: 0.849, implied: 0.7 })] },
    },
    {
      tag: 'longshot_drag',
      fire: { legs: [], parlays: [lost([{ legId: 'weak', implied: 0.64, result: 'loss' }, { legId: 'strong', implied: 0.8, result: 'win' }])] },
      quiet: { legs: [], parlays: [lost([{ legId: 'weak', implied: 0.65, result: 'loss' }, { legId: 'strong', implied: 0.8, result: 'win' }])] },
    },
    {
      tag: 'correlated_sgp_miss',
      fire: { legs: [], parlays: [{ parlayId: 'p', sharedEvent: true, result: 'loss', legs: [{ legId: 'a', implied: 0.7, result: 'loss' }, { legId: 'b', implied: 0.7, result: 'loss' }] }] },
      quiet: { legs: [], parlays: [{ parlayId: 'p', sharedEvent: true, result: 'loss', legs: [{ legId: 'a', implied: 0.7, result: 'loss' }, { legId: 'b', implied: 0.7, result: 'win' }] }] },
    },
    {
      tag: 'high_vig_market',
      fire: { legs: [leg({ legId: 'a', result: 'win', holdPct: 0.06 })] },
      quiet: { legs: [leg({ legId: 'a', result: 'win', holdPct: 0.059 })] },
    },
    {
      tag: 'single_leg_buster',
      fire: { legs: [], parlays: [onlyLoss('p1', 'bust'), onlyLoss('p2', 'bust')] },
      quiet: { legs: [], parlays: [onlyLoss('p1', 'bust')] },
    },
    {
      tag: 'sport_cold_streak',
      fire: { legs: [], rolling: [{ league: 'NHL', hitRate: 0.4, expected: 0.56, n: 10 }] },
      quiet: { legs: [], rolling: [{ league: 'NHL', hitRate: 0.42, expected: 0.56, n: 9 }] },
    },
    {
      tag: 'calibration_gap',
      fire: { legs: [], calibration: [{ bucket: '0.80-0.90', n: 20, gap: 0.1 }] },
      quiet: { legs: [], calibration: [{ bucket: '0.80-0.90', n: 19, gap: 0.1 }] },
    },
    {
      tag: 'gate_cost',
      fire: { legs: [leg({ legId: 'w1', action: 'pass', result: 'win', implied: 0.6, confidence: 0.5 }), leg({ legId: 'w2', action: 'dropped', result: 'win', implied: 0.62, confidence: 0.5 }), leg({ legId: 'l1', result: 'loss' }), leg({ legId: 'l2', result: 'loss' })] },
      quiet: { legs: [leg({ legId: 'w1', action: 'pass', result: 'win', implied: 0.6, confidence: 0.5 }), leg({ legId: 'l1', result: 'loss' }), leg({ legId: 'l2', result: 'loss' })] },
    },
    {
      tag: 'no_call_cost',
      fire: { legs: [leg({ legId: 'n1', action: 'no-call', result: 'pending' }), leg({ legId: 'n2', action: 'no-call', result: 'pending' }), leg({ legId: 'n3', action: 'no-call', result: 'pending' })] },
      quiet: { legs: [leg({ legId: 'n1', action: 'no-call', result: 'pending' }), leg({ legId: 'n2', action: 'no-call', result: 'pending' })] },
    },
    {
      tag: 'stale_price',
      fire: { legs: [leg({ legId: 'a', quoteState: 'cached', quoteAt: '2026-12-07T00:00:00Z', kickoff: '2026-12-07T12:00:00Z' })] },
      quiet: { legs: [leg({ legId: 'a', quoteState: 'cached', quoteAt: '2026-12-07T01:00:00Z', kickoff: '2026-12-07T12:00:00Z' })] },
    },
    {
      tag: 'thin_evidence',
      fire: { legs: [leg({ legId: 'a', rationale: 'no recent games' })] },
      quiet: { legs: [leg({ legId: 'a', result: 'win', rationale: 'no recent games' })] },
    },
    {
      tag: 'injury_flag_ignored',
      fire: { legs: [leg({ legId: 'a', warning: 'Questionable' })] },
      quiet: { legs: [leg({ legId: 'a', warning: null })] },
    },
    {
      tag: 'draw_killed_moneyline',
      fire: { legs: [leg({ legId: 'a', sport: 'Soccer', market: 'moneyline', draw: true })] },
      quiet: { legs: [leg({ legId: 'a', sport: 'Soccer', market: 'moneyline', draw: false })] },
    },
    {
      tag: 'key_number_push',
      fire: { legs: [leg({ legId: 'a', sport: 'Football', market: 'spread', result: 'push', line: -3 })] },
      quiet: { legs: [leg({ legId: 'a', sport: 'Football', market: 'spread', result: 'push', line: -4 })] },
    },
    {
      tag: 'market_beat_model',
      fire: { legs: [], bss: -0.05, gradedModelLegs: 8 },
      quiet: { legs: [], bss: -0.05, gradedModelLegs: 7 },
    },
    {
      tag: 'clean_run',
      fire: { legs: [leg({ legId: 'a', result: 'win', confidence: 0.5, implied: 0.55 })] },
      quiet: { legs: [leg({ legId: 'a', result: 'loss', confidence: 0.5, implied: 0.55 })] },
    },
  ];
  for (const item of cases) {
    assert.equal(diagnose(item.fire).some((tag) => tag.tag === item.tag), true, item.tag);
    assert.equal(diagnose(item.quiet).some((tag) => tag.tag === item.tag), false, `${item.tag} twin`);
  }
});

test('review does not import a gate setter from decisions/judge', async () => {
  const files = await walk(join(process.cwd(), 'review'));
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    assert.equal(/decisions\/judge/.test(text), false, file);
  }
});

function lost(legs: DiagnosticParlay['legs']): DiagnosticParlay {
  return { parlayId: 't', result: 'loss', legs };
}

function onlyLoss(parlayId: string, legId: string): DiagnosticParlay {
  return { parlayId, result: 'loss', legs: [{ legId, implied: 0.7, result: 'loss' }, { legId: `${legId}-win`, implied: 0.8, result: 'win' }] };
}

async function walk(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await walk(path));
    else if (entry.name.endsWith('.ts')) found.push(path);
  }
  return found;
}
