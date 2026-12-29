import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import type { GameBrief, SideBrief } from '../espn/evidence.js';
import { loadSavedSlate } from '../shared/legacy.js';
import { implied } from '../shared/parlay-math.js';
import { resolveRiskPolicy } from '../shared/risk.js';
import { spreadComment } from '../slate/board/decisions.js';
import { type Leg, lastWord, toDecimal } from '../slate/board/legs.js';
import { buildTickets } from '../slate/board/tickets.js';

const ROOT = new URL('..', import.meta.url).pathname;

// Production Leg stamps no oddsAt today (legs.ts has only the board-level
// read time), so these legs carry it as the extra field buildTickets reads.
type LegWithQuote = Leg & { oddsAt?: string | null };

function leg(overrides: Partial<LegWithQuote>): LegWithQuote {
  const price = overrides.price ?? -110;
  return {
    id: 'g1:Alpha',
    eventId: 'g1',
    eventKey: 'g1',
    game: 'Beta @ Alpha',
    pick: 'Alpha to win',
    team: 'Alpha',
    opponent: 'Beta',
    home: true,
    price,
    implied: implied(price) ?? 0,
    commence: '2026-12-14T18:00:00Z',
    book: 'FanDuel',
    spread: null,
    spreadBook: null,
    total: null,
    totalBook: null,
    alternatives: [],
    oppositeSpread: null,
    ...overrides,
  };
}

function ticketsFor(keep: LegWithQuote[], outright = false) {
  return buildTickets({
    keep,
    policy: resolveRiskPolicy(50),
    nick: lastWord,
    paceMoney: new Map(),
    outright,
    briefs: [],
  });
}

test('R24 mixed-book ticket names both books, discloses no single-book combination, and carries book plus quoteAt per leg', () => {
  const { ticketGroups, savedTickets } = ticketsFor([
    leg({ oddsAt: '2026-12-13T12:00:00.000Z' }),
    leg({
      id: 'g2:Beta',
      eventId: 'g2',
      eventKey: 'g2',
      team: 'Beta',
      opponent: 'Alpha',
      home: false,
      price: -200,
      book: 'DraftKings',
      oddsAt: '2026-12-13T13:30:00.000Z',
    }),
  ]);
  assert.equal(ticketGroups.length, 1);
  const row = ticketGroups[0]![0]!;
  assert.match(row[0]!, /% market product$/);
  assert.match(row[1]!, /x product$/);
  assert.match(row[2]!, /Alpha -110 @ FanDuel/);
  assert.match(row[2]!, /7:00 AM/);
  assert.match(row[2]!, /Beta -200 @ DraftKings/);
  assert.match(row[2]!, /8:30 AM/);
  const comment = row[3]!;
  assert.match(comment, /Legs are at FanDuel and DraftKings\. A single book may not offer this combination\./);
  assert.match(comment, /The market product multiplies vig-included prices\. It is not a calibrated hit probability\./);
  assert.match(comment, /The decimal product multiplies each leg's own price\. It is not a sportsbook parlay quote\./);
  assert.match(comment, /clearing 0\.80 is verification confidence, not a win probability/);
  assert.equal(comment.includes('All legs at'), false);

  const ticket = savedTickets[0]!;
  assert.equal(ticket.legs[0]!.book, 'FanDuel');
  assert.equal(ticket.legs[0]!.quoteAt, '2026-12-13T12:00:00.000Z');
  assert.equal(ticket.legs[1]!.book, 'DraftKings');
  assert.equal(ticket.legs[1]!.quoteAt, '2026-12-13T13:30:00.000Z');
  assert.ok(
    ticket.assumptions.includes(
      'These legs were posted at different books. A single book may not offer this combination.',
    ),
  );
  // Disclosure only: the payout product is still the product of leg decimals.
  const expected = toDecimal(-110) * toDecimal(-200);
  assert.ok(Math.abs(ticket.decimalProduct - expected) < 1e-12);
  assert.equal(row[1], `${expected.toFixed(2)}x product`);
});

test('ticket price check stores fair decimal for two and three legs, and omits it without a fair product', () => {
  const priced = (overrides: Partial<LegWithQuote>) => leg({ opponentPrice: -110, price: -150, ...overrides });
  const two = ticketsFor([
    priced({}),
    priced({
      id: 'g2:Beta',
      eventId: 'g2',
      eventKey: 'g2',
      team: 'Beta',
      opponent: 'Alpha',
      price: -120,
      opponentPrice: 100,
    }),
  ]);
  const twoTicket = two.savedTickets[0]!;
  assert.equal(twoTicket.legs.length, 2);
  assert.equal(typeof twoTicket.fairProduct, 'number');
  assert.ok((twoTicket.fairProduct ?? 0) > 0);
  assert.equal(twoTicket.fairDecimal, 1 / twoTicket.fairProduct!);
  assert.equal(twoTicket.payoutVsFairPct, twoTicket.decimalProduct / twoTicket.fairDecimal! - 1);
  assert.ok((twoTicket.payoutVsFairPct ?? 0) < 0);
  assert.equal(two.ticketGroups[0]![0]![1], `${twoTicket.decimalProduct.toFixed(2)}x product`);
  assert.equal(two.ticketGroups[0]![0]!.join(' ').includes('Pays'), false);

  const three = ticketsFor([
    priced({}),
    priced({
      id: 'g2:Beta',
      eventId: 'g2',
      eventKey: 'g2',
      team: 'Beta',
      opponent: 'Alpha',
      price: -120,
      opponentPrice: 100,
    }),
    priced({
      id: 'g3:Gamma',
      eventId: 'g3',
      eventKey: 'g3',
      team: 'Gamma',
      opponent: 'Delta',
      price: -130,
      opponentPrice: 110,
    }),
  ]);
  const threeTicket = three.savedTickets.find((ticket) => ticket.legs.length === 3);
  assert.ok(threeTicket);
  assert.equal(threeTicket.fairDecimal, 1 / threeTicket.fairProduct!);
  assert.equal(threeTicket.payoutVsFairPct, threeTicket.decimalProduct / threeTicket.fairDecimal! - 1);
  const marketOrder = three.savedTickets.map((ticket) => ticket.marketProduct);
  const ranked = [...marketOrder].sort((left, right) => right - left);
  assert.deepEqual(marketOrder, ranked);
  assert.equal(three.savedTickets[0]!.legs.length, 2);
  assert.equal(three.ticketGroups[0]![0]![1], `${three.savedTickets[0]!.decimalProduct.toFixed(2)}x product`);

  const missing = ticketsFor([
    leg({ price: -150 }),
    priced({
      id: 'g2:Beta',
      eventId: 'g2',
      eventKey: 'g2',
      team: 'Beta',
      opponent: 'Alpha',
      price: -120,
      opponentPrice: 100,
    }),
  ]);
  const bare = missing.savedTickets[0]!;
  assert.equal('fairProduct' in bare, false);
  assert.equal('fairDecimal' in bare, false);
  assert.equal('payoutVsFairPct' in bare, false);
  assert.equal(missing.ticketGroups[0]![0]![1], `${bare.decimalProduct.toFixed(2)}x product`);
});

test('R24 same-book ticket says all legs at that book and invents no quote time', () => {
  const { ticketGroups, savedTickets } = ticketsFor([
    leg({}),
    leg({ id: 'g2:Beta', eventId: 'g2', eventKey: 'g2', team: 'Beta', opponent: 'Alpha', price: -200 }),
  ]);
  const row = ticketGroups[0]![0]!;
  assert.match(row[2]!, /Alpha -110 @ FanDuel \+ Beta -200 @ FanDuel$/);
  assert.match(row[3]!, /All legs at FanDuel\./);
  assert.equal(row[3]!.includes('may not offer this combination'), false);
  assert.equal('quoteAt' in savedTickets[0]!.legs[0]!, false);
  assert.equal(savedTickets[0]!.legs[0]!.quoteAt, undefined);
});

test('R24 shared-race ticket discloses legs are not independent and still builds (F1 permission preserved)', () => {
  const { ticketGroups, savedTickets } = ticketsFor(
    [
      leg({
        id: 'race:DriverA:to win the race',
        eventId: 'race-7',
        eventKey: 'race-7:DriverA',
        team: 'DriverA',
        opponent: 'DriverB',
        price: -400,
        phrase: 'to win the race',
      }),
      leg({
        id: 'race:DriverB:to finish top 2',
        eventId: 'race-7',
        eventKey: 'race-7:DriverB',
        team: 'DriverB',
        opponent: 'DriverA',
        price: -150,
        phrase: 'to finish top 2',
      }),
    ],
    true,
  );
  assert.equal(ticketGroups.length, 1);
  const row = ticketGroups[0]![0]!;
  assert.match(row[2]!, /DriverA to win the race -400 @ FanDuel/);
  assert.match(row[2]!, /DriverB to finish top 2 -150 @ FanDuel/);
  assert.match(row[3]!, /Legs from the same race are not independent\./);
  assert.ok(
    savedTickets[0]!.assumptions.includes('More than one leg is from the same race. Those legs are not independent.'),
  );
});

function side(name: string): SideBrief {
  return {
    name,
    short: name,
    record: '1-0',
    rest: 'off a bye',
    injury: 'no significant injuries listed',
    margin: null,
    scored: null,
    allowed: null,
  };
}

test('R24 integer spread flip carries the push disclosure, fractional and supported spreads do not', () => {
  const brief: GameBrief = { text: '', pick: side('Alpha'), opponent: side('Beta') };
  const contradicted = { verdict: 'contradicted' as const, confidence: 0.85, status: 'ready' as const };
  const whole = spreadComment(
    leg({ spread: { point: -3, price: -110 }, spreadBook: 'FanDuel' }),
    brief,
    contradicted,
    lastWord,
    resolveRiskPolicy(50),
  );
  assert.match(
    whole,
    /Whole-number flip: a margin of exactly 3 pushes both sides, so the opposite side does not win by that margin\./,
  );

  const wholeUnderdog = spreadComment(
    leg({ spread: { point: 3, price: -110 }, spreadBook: 'FanDuel' }),
    brief,
    contradicted,
    lastWord,
    resolveRiskPolicy(50),
  );
  assert.match(wholeUnderdog, /Whole-number flip: a margin of exactly 3 pushes both sides/);

  const fractional = spreadComment(
    leg({ spread: { point: -3.5, price: -110 }, spreadBook: 'FanDuel' }),
    brief,
    contradicted,
    lastWord,
    resolveRiskPolicy(50),
  );
  assert.equal(fractional.includes('Whole-number flip'), false);

  const supported = spreadComment(
    leg({ spread: { point: -3, price: -110 }, spreadBook: 'FanDuel' }),
    brief,
    { verdict: 'supported', confidence: 0.85, status: 'ready' },
    lastWord,
    resolveRiskPolicy(50),
  );
  assert.equal(supported.includes('Whole-number flip'), false);
});

test('R24 old saves without quoteAt load, and a malformed quoteAt fails the load', () => {
  const slateWithLeg = (ticketLeg: Record<string, unknown>) => ({
    savedAt: '2026-12-13T12:00:00.000Z',
    groups: [] as string[][][],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: {
              title: 'NFL',
              groups: [] as string[][][],
              tickets: [
                {
                  id: 'ticket-1',
                  legs: [ticketLeg],
                  marketProduct: 0.5,
                  decimalProduct: 2,
                  assumptions: [],
                  comment: 'c',
                },
              ],
            },
            props: { title: 'Props', groups: [] as string[][][] },
          },
        ],
      },
    ],
  });
  const baseLeg = {
    decisionId: 'g1:Alpha',
    eventId: 'g1',
    team: 'Alpha',
    book: 'FanDuel',
    americanPrice: -110,
    kickoff: '2026-12-14T18:00:00Z',
  };
  assert.equal(loadSavedSlate(slateWithLeg(baseLeg)).ok, true);
  assert.equal(loadSavedSlate(slateWithLeg({ ...baseLeg, quoteAt: null })).ok, true);
  assert.equal(loadSavedSlate(slateWithLeg({ ...baseLeg, quoteAt: '2026-12-13T12:00:00.000Z' })).ok, true);
  assert.equal(loadSavedSlate(slateWithLeg({ ...baseLeg, quoteAt: 42 })).ok, false);
  assert.equal(loadSavedSlate(slateWithLeg({ ...baseLeg, quoteAt: 'not-a-date' })).ok, false);
});

test('R24 golden fixture ticket update is text-only: legs, prices, and products stay pinned', async () => {
  const fixture = JSON.parse(await readFile(join(ROOT, 'test', 'fixtures', 'golden', 'boards.json'), 'utf8')) as {
    cases: Array<{
      name: string;
      expected: {
        ticketGroups: string[][][];
        tickets: Array<{
          legs: Array<{ team: string; book: string | null; americanPrice: number | null }>;
          marketProduct: number;
          decimalProduct: number;
          comment: string;
        }>;
      };
    }>;
  };
  const withTickets = fixture.cases.filter((item) => item.expected.tickets.length);
  assert.deepEqual(
    withTickets.map((item) => item.name),
    ['nfl-mixed', 'nba', 'soccer-3way', 'f1'],
  );
  for (const item of withTickets) {
    const ticket = item.expected.tickets[0]!;
    const row = item.expected.ticketGroups[0]![0]!;
    // Products are unchanged math over the unchanged leg prices.
    const decimalProduct = ticket.legs.reduce((product, legText) => product * toDecimal(legText.americanPrice!), 1);
    assert.ok(Math.abs(ticket.decimalProduct - decimalProduct) < 1e-9, item.name);
    const marketProduct = ticket.legs.reduce((product, legText) => product * (implied(legText.americanPrice!) ?? 0), 1);
    assert.ok(Math.abs(ticket.marketProduct - marketProduct) < 1e-9, item.name);
    assert.equal(row[0], `${(ticket.marketProduct * 100).toFixed(1)}% market product`, item.name);
    assert.equal(row[1], `${ticket.decimalProduct.toFixed(2)}x product`, item.name);
    for (const ticketLeg of ticket.legs) {
      assert.equal(ticketLeg.book, 'FanDuel', item.name);
      assert.match(row[2]!, new RegExp(`${ticketLeg.team} .* @ FanDuel`), item.name);
    }
    assert.match(row[3]!, /verification confidence, not a win probability\. All legs at FanDuel\./, item.name);
    assert.equal(ticket.comment, row[3], item.name);
    if (item.name === 'f1') assert.match(row[3]!, /Legs from the same race are not independent\./);
  }
});
