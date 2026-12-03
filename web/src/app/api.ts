import type { AnalyzeSlipRequest, CapabilitiesDto, CompareDto, ParlayAnalysisDto, ParlayListDto, ParlayRecordDto, ParlaySlipDto, RunRequest, RunSummaryDto, SavedOddsDto, SlateDto } from '../../../shared/contracts.js';

export class ApiError extends Error {
  status: number;
  code: string;
  runId: string | null;
  constructor(status: number, code: string, message: string, runId: string | null) {
    super(message);
    this.status = status;
    this.code = code;
    this.runId = runId;
  }
}

let csrf = '';
let submissionKey: string | null = null;
let submissionBody = '';

export function rememberSession(token: string) {
  csrf = token;
}

export function currentCsrf() {
  return csrf;
}

export async function signOut() {
  const response = await fetch('/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrf,
    },
    body: '{}',
  });
  if (!response.ok) return;
  const body = await response.json() as { location?: string };
  if (body.location) window.location.assign(body.location);
}

export function currentSubmissionKey(body: string) {
  if (!submissionKey || submissionBody !== body) {
    submissionKey = `t${Date.now()}.${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    submissionBody = body;
  }
  return submissionKey;
}

export function rotateSubmissionKey() {
  submissionKey = null;
  submissionBody = '';
}

async function parse(response: Response) {
  const text = await response.text();
  const body = text ? JSON.parse(text) as { code?: string; message?: string; runId?: string | null } : {};
  if (!response.ok) {
    throw new ApiError(response.status, body.code ?? 'INTERNAL', body.message ?? 'The request failed.', body.runId ?? null);
  }
  return body;
}

export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
  return parse(response) as Promise<T>;
}

export async function apiPost<T>(path: string, body: unknown, key?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf,
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new ApiError(0, 'NETWORK', error instanceof Error ? error.message : 'The network request failed.', null);
  }
  return parse(response) as Promise<T>;
}

export function bootstrap() {
  return apiGet<CapabilitiesDto>('/api/v1/bootstrap');
}

export function slate(runId: string, zone: string) {
  return apiGet<SlateDto>(`/api/v1/runs/${runId}/slate?zone=${zone}`);
}

export function runSummary(runId: string) {
  return apiGet<RunSummaryDto>(`/api/v1/runs/${runId}`);
}

export function runs(cursor?: string | null) {
  const query = new URLSearchParams({ limit: '50' });
  if (cursor) query.set('cursor', cursor);
  return apiGet<{ runs: RunSummaryDto[]; nextCursor: string | null }>(`/api/v1/runs?${query.toString()}`);
}

export function savedOdds() {
  return apiGet<SavedOddsDto>('/api/v1/saved-odds');
}

export function compare(left: string, right: string) {
  return apiGet<CompareDto>(`/api/v1/compare?left=${encodeURIComponent(left)}&right=${encodeURIComponent(right)}`);
}

export function startRun(body: RunRequest, key: string) {
  return apiPost<{ runId: string; status: string; eventsUrl: string; slateUrl: string }>('/api/v1/runs', body, key);
}

export function cancelRun(runId: string) {
  return apiPost<RunSummaryDto>(`/api/v1/runs/${runId}/cancel`, {});
}

export function resolveParlayLink(text: string) {
  return apiPost<ParlaySlipDto>('/api/v1/parlay-intelligence/resolve', { text });
}

export function analyzeParlaySlip(body: AnalyzeSlipRequest) {
  return apiPost<ParlayAnalysisDto>('/api/v1/parlay-intelligence/analyze', body);
}

export function listParlaySlips() {
  return apiGet<ParlayListDto>('/api/v1/parlay-intelligence');
}

export function getParlaySlip(slipId: string) {
  return apiGet<ParlayRecordDto>(`/api/v1/parlay-intelligence/${slipId}`);
}

export async function deleteParlaySlip(slipId: string) {
  const response = await fetch(`/api/v1/parlay-intelligence/${slipId}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrf,
    },
    body: '{}',
  });
  await parse(response);
}
