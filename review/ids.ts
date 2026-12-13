import { createHash } from 'node:crypto';

export function sha256(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

export function legIdFor(runId: string, decisionId: string, boardKind: string) {
  return `leg_${sha256(`${runId}|${decisionId}|${boardKind}`).slice(0, 24)}`;
}

export function parlayIdFor(runId: string, league: string, ticketId: string) {
  return `par_${sha256(`${runId}|${league}|${ticketId}`).slice(0, 24)}`;
}

export function postmortemId() {
  return `pm_${sha256(`${Date.now()}|${Math.random()}`).slice(0, 16)}`;
}

export function lessonId() {
  return `les_${sha256(`${Date.now()}|${Math.random()}`).slice(0, 16)}`;
}
