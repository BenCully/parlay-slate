import assert from 'node:assert/strict';
import test from 'node:test';
import { resetDecisionBreaker, selectDecisionModel, verify } from '../decisions/judge.js';
import { factsText, judgeState, type LegFacts } from '../intelligence/evidence.js';
import {
  type JudgeAnswer,
  type JudgeClient,
  judgeLeg,
  judgementFrom,
  judgePair,
  legQuestions,
} from '../intelligence/judge.js';
import { explainLeg } from '../intelligence/reasoning.js';
import type { ResolvedLegDto } from '../shared/contracts.js';

const facts: LegFacts = {
  covered: true,
  record: '9-2',
  margin: 8.4,
  scored: 27.2,
  allowed: 18.8,
  rest: 'a normal week',
  injury: 'no significant injuries listed',
  opponentRecord: '4-7',
  opponentMargin: -4.1,
  opponentScored: 16.8,
  opponentAllowed: 24.2,
  table: null,
  opponentTable: null,
  playerLine: null,
  brief: 'Chiefs are 9-2 with a +8.4 recent margin.',
};

function answer(choice: string, confidence: number, factor = 'helps_pick'): JudgeAnswer {
  const other = (1 - confidence) / 2;
  return {
    answers: {
      verdict: {
        type: 'choice',
        choice,
        confidence,
        probabilities: {
          supported: choice === 'supported' ? confidence : other,
          contradicted: choice === 'contradicted' ? confidence : other,
          unsupported: choice === 'unsupported' ? confidence : other,
        },
      },
      strength: {
        type: 'score',
        score: 3,
        probabilities: { 0: 0.02, 1: 0.04, 2: 0.1, 3: 0.7, 4: 0.14 },
      },
      formFactor: {
        type: 'choice',
        choice: factor,
        probabilities: {
          helps_pick: factor === 'helps_pick' ? 0.8 : 0.1,
          neutral: 0.1,
          hurts_pick: factor === 'hurts_pick' ? 0.8 : 0.1,
        },
      },
      matchupFactor: {
        type: 'choice',
        choice: factor,
        probabilities: { helps_pick: 0.7, neutral: 0.2, hurts_pick: 0.1 },
      },
      availabilityFactor: {
        type: 'choice',
        choice: 'neutral',
        probabilities: { helps_pick: 0.2, neutral: 0.6, hurts_pick: 0.2 },
      },
    },
    usage: { input_tokens: 20, output_tokens: 8 },
  };
}

function client(response: JudgeAnswer): JudgeClient {
  return {
    ask: async (state) => {
      assert.equal(state.factualEvidence.includes(state.claim), false);
      assert.equal(state.factualEvidence.includes('very likely'), false);
      return response;
    },
  };
}

const leg = {
  legId: 'leg_test0001',
  selectionRef: null,
  sport: 'Football',
  league: 'NFL',
  oddsKey: 'americanfootball_nfl',
  eventId: '1',
  matchup: 'Las Vegas Raiders @ Kansas City Chiefs',
  homeTeam: 'Kansas City Chiefs',
  awayTeam: 'Las Vegas Raiders',
  kickoff: '2026-12-07T21:25:00.000Z',
  kickoffLabel: 'Sun Dec 7, 4:25 PM',
  market: 'spread',
  statKey: null,
  selectionLabel: 'Kansas City Chiefs -3.5',
  team: 'Kansas City Chiefs',
  player: null,
  side: 'Kansas City Chiefs',
  point: -3.5,
  sharedAmericanPrice: -110,
  liveAmericanPrice: -110,
  effectiveAmericanPrice: -110,
  effectiveBook: 'Hard Rock Bet',
  bestPrice: { american: -108, book: 'FanDuel' },
  rawImpliedProb: 0.524,
  fairWinProb: 0.5,
  probMethod: 'devig-2way',
  status: 'resolved',
  note: null,
} satisfies ResolvedLegDto;

test('the claim stays out of the evidence sent to Jev', () => {
  const claim = 'Kansas City Chiefs covers -3.5';
  const state = judgeState(claim, facts, 'spread');
  assert.equal(state.claim, claim);
  assert.equal(state.factualEvidence.includes(claim), false);
  assert.match(factsText(facts), /9-2/);
  assert.equal(Object.keys(legQuestions()).join(','), 'verdict,strength,formFactor,matchupFactor,availabilityFactor');
});

test('supported at 0.80 is a take and a lower support is a lean', async () => {
  const take = await judgeLeg('Kansas City Chiefs covers -3.5', facts, 'spread', client(answer('supported', 0.91)));
  assert.equal(take.grade, 'take');
  const lean = await judgeLeg('Kansas City Chiefs covers -3.5', facts, 'spread', client(answer('supported', 0.72)));
  assert.equal(lean.grade, 'lean');
  const pass = await judgeLeg(
    'Kansas City Chiefs covers -3.5',
    facts,
    'spread',
    client(answer('unsupported', 0.6, 'neutral')),
  );
  assert.equal(pass.grade, 'pass');
  const fade = judgementFrom(answer('contradicted', 0.88, 'hurts_pick'));
  assert.equal(fade.grade, 'fade');
  const card = explainLeg(leg, facts, fade);
  assert.match(card.headline, /Risky leg/);
  assert.equal(
    card.bullets.some((bullet) => bullet.label === 'Recent form'),
    true,
  );
});

test('null token counts stay unknown and numeric counts still map', () => {
  const numeric = judgementFrom(answer('supported', 0.9));
  assert.equal(numeric.grade, 'take');
  assert.equal(numeric.inputTokens, 20);
  assert.equal(numeric.outputTokens, 8);

  const missing = judgementFrom({
    ...answer('supported', 0.9),
    usage: { input_tokens: null, output_tokens: null },
  });
  assert.equal(missing.grade, numeric.grade);
  assert.equal(missing.verdict, numeric.verdict);
  assert.equal(missing.confidence, numeric.confidence);
  assert.equal(missing.inputTokens, null);
  assert.equal(missing.outputTokens, null);
});

test('an unsupported sport does not call Jev', async () => {
  let called = false;
  const result = await judgeLeg('Player wins', { ...facts, covered: false }, 'other', {
    ask: async () => {
      called = true;
      return answer('supported', 0.9);
    },
  });
  assert.equal(called, false);
  assert.equal(result.grade, 'no-call');
});

test('a same-game pair can be marked conflicting', async () => {
  const relation = await judgePair('Over 46.5', 'Under 1.5 passing touchdowns', {
    ask: async () => ({
      answers: {
        pairRelation: {
          choice: 'conflicting_legs',
          probabilities: { conflicting_legs: 0.8, independent: 0.1, correlated_boost: 0.1 },
        },
      },
    }),
  });
  assert.equal(relation, 'conflicting_legs');
});

const verifyClaim = {
  claims: [{ id: 'c1', claim: 'Chiefs win.', evidence: 'Chiefs are 9-2.' }],
  minConfidence: 0.8,
};

function jevChoiceClient(
  confidence: number,
  probabilities: { supported: number; contradicted: number; unsupported: number },
) {
  return {
    systemOne: async () => ({
      model: 'jev-test',
      usage: { input_tokens: 12, output_tokens: 4 },
      answers: {
        claim_0: {
          type: 'choice',
          choice: 'supported',
          confidence,
          probabilities,
        },
      },
    }),
  };
}

test('model=jev reviews a 0.70 chosen probability when the provider confidence is 0.95', async () => {
  selectDecisionModel('jev');
  resetDecisionBreaker();
  try {
    const result = await verify(verifyClaim, {
      client: jevChoiceClient(0.95, { supported: 0.7, contradicted: 0.2, unsupported: 0.1 }),
    });
    const check = result.checks[0];
    assert.equal(check?.verdict, 'supported');
    assert.equal(check?.status, 'review');
    assert.equal(check?.confidence, 0.7);
    assert.equal(check?.providerConfidence, 0.95);
  } finally {
    resetDecisionBreaker();
    selectDecisionModel('jev');
  }
});

test('model=jev is ready at a 0.85 chosen probability when the provider confidence is 0.6', async () => {
  selectDecisionModel('jev');
  resetDecisionBreaker();
  try {
    const result = await verify(verifyClaim, {
      client: jevChoiceClient(0.6, { supported: 0.85, contradicted: 0.1, unsupported: 0.05 }),
    });
    const check = result.checks[0];
    assert.equal(check?.verdict, 'supported');
    assert.equal(check?.status, 'ready');
    assert.equal(check?.confidence, 0.85);
    assert.equal(check?.providerConfidence, 0.6);
  } finally {
    resetDecisionBreaker();
    selectDecisionModel('jev');
  }
});

test('model=jev fails the whole group when the chosen probability is missing or not finite', async () => {
  selectDecisionModel('jev');
  resetDecisionBreaker();
  try {
    const missingClient = {
      systemOne: async () => ({
        model: 'jev-test',
        usage: { input_tokens: 12, output_tokens: 4 },
        answers: {
          claim_0: {
            type: 'choice',
            choice: 'supported',
            confidence: 0.9,
            probabilities: { contradicted: 0.5, unsupported: 0.5 },
          },
        },
      }),
    };
    await assert.rejects(verify(verifyClaim, { client: missingClient }), /probability|record|valid/i);
    resetDecisionBreaker();
    const nonFiniteClient = {
      systemOne: async () => ({
        model: 'jev-test',
        usage: { input_tokens: 12, output_tokens: 4 },
        answers: {
          claim_0: {
            type: 'choice',
            choice: 'supported',
            confidence: 0.9,
            probabilities: { supported: Number.NaN, contradicted: 0.5, unsupported: 0.5 },
          },
        },
      }),
    };
    await assert.rejects(verify(verifyClaim, { client: nonFiniteClient }), /finite|number|probability|valid/i);
  } finally {
    resetDecisionBreaker();
    selectDecisionModel('jev');
  }
});
