import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  AnalyzedLegDto,
  ParlayAnalysisDto,
  ParlayListDto,
  ParlaySlipDto,
  ResolvedLegDto,
} from '../../../../shared/contracts.js';
import {
  formatAmerican,
  formatMoney,
  formatPercent,
  gradeRank,
  quoteSlip,
  type SlipQuote,
} from '../../../../shared/parlay-math.js';
import { BOOK_LABEL, detectBook } from '../../../../shared/share-link.js';
import { kickoffLabel } from '../../../../shared/time.js';
import { useBootstrap } from '../../app/AppShell';
import {
  ApiError,
  analyzeParlaySlip,
  deleteParlaySlip,
  getParlaySlip,
  listParlaySlips,
  resolveParlayLink,
} from '../../app/api';
import { Badge, type BadgeTone } from '../../components/Badge';
import { Button } from '../../components/Button';
import { CopyButton } from '../../components/CopyButton';
import { StateView } from '../../components/StateView';
import shell from '../../styles/ui.module.css';
import { displayTimeZone } from '../format';
import { Meter } from '../slate/meters';
import styles from './intelligence.module.css';

export type Leg = ResolvedLegDto | AnalyzedLegDto;

// Unsaved leg edits by slip id, so leaving and returning to a slip in this tab
// restores them. Cleared when analysis saves them, when the slip is deleted, and
// when the same link is loaded afresh.
export const editDrafts = new Map<string, { legs: Leg[]; checked: Record<string, boolean> }>();

export const TONE: Record<string, BadgeTone> = {
  take: 'take',
  lean: 'lean',
  pass: 'pass',
  fade: 'call',
  'no-call': 'call',
};
export const MARKETS = ['moneyline', 'spread', 'total', 'prop', 'other'] as const;

export function slipNotFound(error: unknown) {
  return (
    typeof error === 'object' &&
    error != null &&
    'code' in error &&
    (error as { code?: string }).code === 'SLIP_NOT_FOUND'
  );
}

export function isAnalyzed(leg: Leg): leg is AnalyzedLegDto {
  return 'headline' in leg;
}

export function priced(leg: Leg) {
  return leg.status === 'resolved' && leg.effectiveAmericanPrice != null;
}

export function ready(leg: Leg) {
  return (
    leg.status !== 'needs-edit' &&
    leg.effectiveAmericanPrice != null &&
    leg.market !== 'other' &&
    Boolean(leg.selectionLabel) &&
    Boolean(leg.league)
  );
}

export async function readClipboard() {
  if (!navigator.clipboard?.readText) throw new Error('clipboard unavailable');
  return navigator.clipboard.readText();
}

export function previewHeadline(quote: SlipQuote) {
  if (quote.fairCombinedWinProb == null) return 'The link did not include a readable line.';
  const one = quote.oneInN == null ? '' : ` (~1 in ${quote.oneInN})`;
  return `${formatPercent(quote.fairCombinedWinProb)} fair chance${one}.`;
}

export function composed(leg: Leg) {
  if (leg.player && leg.side)
    return `${leg.player} ${leg.side}${leg.point == null ? '' : ` ${leg.point}`}`.replace(/\s+/g, ' ').trim();
  if (leg.market === 'total' && leg.side) return `${leg.side}${leg.point == null ? '' : ` ${leg.point}`}`.trim();
  if (leg.market === 'spread' && leg.side && leg.point != null)
    return `${leg.side} ${leg.point > 0 ? '+' : ''}${leg.point}`;
  if (leg.side) return leg.side;
  return leg.selectionLabel;
}

export function applyLeg(leg: Leg, partial: Partial<Leg>, relabel: boolean): Leg {
  const next = { ...leg, ...partial };
  if (next.awayTeam && next.homeTeam) next.matchup = `${next.awayTeam} @ ${next.homeTeam}`;
  // A side that names one of the clubs is that club: the heading and the Jev
  // claim follow the team, not the side.
  if (next.side && (next.market === 'moneyline' || next.market === 'spread')) {
    const side = next.side.trim().toLowerCase();
    if (next.homeTeam && side === next.homeTeam.trim().toLowerCase()) next.team = next.homeTeam;
    else if (next.awayTeam && side === next.awayTeam.trim().toLowerCase()) next.team = next.awayTeam;
  }
  if (relabel) next.selectionLabel = composed(next);
  next.status = ready({ ...next, status: 'resolved' }) ? 'resolved' : 'needs-edit';
  return next;
}

export function pricePatch(raw: string): Partial<Leg> {
  const price = Number(raw);
  if (!raw.trim() || !Number.isFinite(price) || price === 0) {
    return {
      effectiveAmericanPrice: null,
      liveAmericanPrice: null,
      rawImpliedProb: null,
      fairWinProb: null,
      probMethod: 'unknown',
    };
  }
  // The browser does not hold the market's other posted prices, so an edited leg
  // keeps the raw, vig-included probability; the server devigs both sides on save.
  const probability = price < 0 ? -price / (-price + 100) : 100 / (price + 100);
  return {
    effectiveAmericanPrice: price,
    liveAmericanPrice: price,
    rawImpliedProb: probability,
    fairWinProb: null,
    probMethod: 'raw-onesided',
  };
}

export function blankLeg(index: number): ResolvedLegDto {
  return {
    legId: `leg_local_${index}_${Date.now()}`,
    selectionRef: null,
    sport: null,
    league: null,
    oddsKey: null,
    eventId: null,
    matchup: 'Unknown matchup',
    homeTeam: null,
    awayTeam: null,
    kickoff: null,
    kickoffLabel: null,
    market: 'other',
    statKey: null,
    selectionLabel: 'New leg',
    team: null,
    player: null,
    side: null,
    point: null,
    sharedAmericanPrice: null,
    liveAmericanPrice: null,
    effectiveAmericanPrice: null,
    effectiveBook: null,
    bestPrice: null,
    rawImpliedProb: null,
    fairWinProb: null,
    probMethod: 'unknown',
    status: 'needs-edit',
    note: 'Add the selection and the American price.',
  };
}
