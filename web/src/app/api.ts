import type {
  AnalyticsBreakdownDto,
  AnalyticsFiltersDto,
  AnalyticsOverviewDto,
  AnalyticsSportDto,
  AnalyticsTrendDto,
} from '../../../shared/analytics-contracts.js';
import type {
  AuthMeDto,
  AuthOkDto,
  LoginChallengeDto,
  LoginSuccessDto,
  MfaSetupDto,
} from '../../../shared/auth-contracts.js';
import type {
  AnalyzeSlipRequest,
  CapabilitiesDto,
  CompareDto,
  ParlayAnalysisDto,
  ParlayListDto,
  ParlayRecordDto,
  ParlaySlipDto,
  RunRequest,
  RunSummaryDto,
  SavedOddsDto,
  SlateDto,
} from '../../../shared/contracts.js';
import type {
  FetchOutcomesResultDto,
  LegOutcomeDto,
  LessonDto,
  PostmortemDto,
  ReviewRunDto,
  ReviewRunListDto,
  WhatIfDto,
} from '../../../shared/review-contracts.js';
import type { UserUsageDto } from '../../../shared/user-usage.js';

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
  const body = (await response.json()) as { location?: string };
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
  const body = text ? (JSON.parse(text) as { code?: string; message?: string; runId?: string | null }) : {};
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body.code ?? 'INTERNAL',
      body.message ?? 'The request failed.',
      body.runId ?? null,
    );
  }
  return body;
}

async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(path, {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  });
  return parse(response) as Promise<T>;
}

async function apiSend<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    throw new ApiError(0, 'NETWORK', error instanceof Error ? error.message : 'The network request failed.', null);
  }
  return parse(response) as Promise<T>;
}

function apiPut<T>(path: string, body: unknown) {
  return apiSend<T>('PUT', path, body);
}

function apiPatch<T>(path: string, body: unknown) {
  return apiSend<T>('PATCH', path, body);
}

function apiDelete<T>(path: string, body: unknown = {}) {
  return apiSend<T>('DELETE', path, body);
}

async function apiPost<T>(path: string, body: unknown, key?: string): Promise<T> {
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

export function runs(cursor?: string | null, filters?: { model?: string; status?: string; source?: string }) {
  const query = new URLSearchParams({ limit: '50' });
  if (cursor) query.set('cursor', cursor);
  if (filters?.model) query.set('model', filters.model);
  if (filters?.status) query.set('status', filters.status);
  if (filters?.source) query.set('source', filters.source);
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

export function reviewRuns(search = '', cursor?: string | null) {
  const query = new URLSearchParams(search);
  query.set('limit', '50');
  if (cursor) query.set('cursor', cursor);
  return apiGet<ReviewRunListDto>(`/api/v1/review/runs?${query.toString()}`);
}

export function reviewRun(runId: string) {
  return apiGet<ReviewRunDto>(`/api/v1/review/runs/${runId}`);
}

export function reviewRunExists(runId: string) {
  return apiGet<{ exists: boolean }>(`/api/v1/review/runs/${runId}/exists`);
}

export function reviewRunIds() {
  return apiGet<{ runIds: string[] }>('/api/v1/review/run-ids');
}

export function matchCandidates(legId: string) {
  return apiGet<{ events: { espnEventId: string; label: string }[] }>(`/api/v1/review/legs/${legId}/candidates`);
}

export function matchLeg(legId: string, espnEventId: string) {
  return apiPost<LegOutcomeDto>(`/api/v1/review/legs/${legId}/match`, { espnEventId });
}

export function importReview() {
  return apiPost<{ imported: number }>('/api/v1/review/import', {});
}

export function fetchReviewOutcomes(runId: string) {
  return apiPost<FetchOutcomesResultDto>(`/api/v1/review/runs/${runId}/fetch-outcomes`, {});
}

export function fetchPendingOutcomes() {
  return apiPost<FetchOutcomesResultDto>('/api/v1/review/fetch-pending', { sinceDays: 7 });
}

export function saveLegOutcome(legId: string, body: { result: string; note: string; actualText?: string | null }) {
  return apiPut<LegOutcomeDto>(`/api/v1/review/legs/${legId}/outcome`, body);
}

export function resetLegOutcome(legId: string) {
  return apiDelete<LegOutcomeDto>(`/api/v1/review/legs/${legId}/outcome`, {});
}

export function generateCritique(runId: string, provider: 'template' | 'jev' | 'tail-jev') {
  return apiPost<ReviewRunDto['critiques'][number]>(`/api/v1/review/runs/${runId}/postmortem`, {
    provider,
  });
}

export function saveRunNotes(runId: string, notes: string) {
  return apiPut<{ notes: string; updatedAt: string }>(`/api/v1/review/runs/${runId}/notes`, {
    notes,
  });
}

export function reviewLessons() {
  return apiGet<{ lessons: LessonDto[] }>('/api/v1/review/lessons');
}

export function reviewPlaybook() {
  return apiGet<{ lessons: LessonDto[] }>('/api/v1/review/playbook');
}

export function createReviewLesson(body: {
  title: string;
  body: string;
  category: string;
  targetArea: string;
  scope?: Record<string, string>;
  runId?: string;
  origin?: string;
}) {
  return apiPost<LessonDto>('/api/v1/review/lessons', body);
}

export function validateReviewLesson(id: string, holdoutDate?: string) {
  return apiPost<LessonDto>(`/api/v1/review/lessons/${id}/validate`, { holdoutDate });
}

export function patchPostmortem(id: string, body: { humanNotes?: string | null; humanRating?: number | null }) {
  // The server COALESCEs, so a null or omitted field leaves the stored value.
  // Only send fields the caller actually set; there is no clear-from-UI path.
  const patch: { humanNotes?: string; humanRating?: number } = {};
  if (body.humanNotes != null) patch.humanNotes = body.humanNotes;
  if (body.humanRating != null) patch.humanRating = body.humanRating;
  return apiPatch<PostmortemDto>(`/api/v1/review/postmortems/${id}`, patch);
}

export function patchReviewLesson(
  id: string,
  body: {
    status?: LessonDto['status'];
    appliedRef?: string;
    title?: string;
    body?: string;
    scope?: Record<string, unknown>;
  },
) {
  const patch: {
    status?: LessonDto['status'];
    appliedRef?: string;
    title?: string;
    body?: string;
    scope?: Record<string, unknown>;
  } = {};
  if (body.status != null) patch.status = body.status;
  if (body.appliedRef) patch.appliedRef = body.appliedRef;
  if (body.title != null) patch.title = body.title;
  if (body.body != null) patch.body = body.body;
  if (body.scope != null) patch.scope = body.scope;
  return apiPatch<LessonDto>(`/api/v1/review/lessons/${id}`, patch);
}

export type WhatIfBody = {
  rule:
    | {
        type: 'exclude-slice';
        sport?: string;
        league?: string;
        market?: string;
        impliedMin?: number;
        impliedMax?: number;
      }
    | { type: 'min-confidence'; min: number }
    | { type: 'max-legs'; max: number }
    | { type: 'exclude-high-vig'; holdMin: number }
    | { type: 'require-fresh-price'; maxAgeHours: number };
  from?: string;
  to?: string;
  holdoutDate?: string;
};

export function reviewWhatIf(body: WhatIfBody) {
  return apiPost<WhatIfDto>('/api/v1/review/whatif', body);
}

export function userUsage(range: UserUsageDto['range'], zone: string) {
  const params = new URLSearchParams();
  if (range !== 'all') params.set('range', range);
  if (zone) params.set('zone', zone);
  const query = params.toString();
  return apiGet<UserUsageDto>(`/api/v1/user-analytics${query ? `?${query}` : ''}`);
}

export function analyticsOverview(search: string) {
  return apiGet<AnalyticsOverviewDto>(`/api/v1/analytics/overview?${search}`);
}

export function analyticsSport(sportId: string, search: string) {
  return apiGet<AnalyticsSportDto>(`/api/v1/analytics/sports/${sportId}?${search}`);
}

export function analyticsTrend(sportId: string, search: string) {
  return apiGet<AnalyticsTrendDto>(`/api/v1/analytics/sports/${sportId}/trend?${search}`);
}

export function analyticsFilters() {
  return apiGet<AnalyticsFiltersDto>('/api/v1/analytics/filters');
}

export function analyticsBreakdowns(search: string, dimension: string) {
  const query = new URLSearchParams(search);
  query.set('dimension', dimension);
  return apiGet<AnalyticsBreakdownDto>(`/api/v1/analytics/breakdowns?${query.toString()}`);
}

export function analyticsExportUrl(search: string) {
  return `/api/v1/analytics/export.csv${search ? `?${search}` : ''}`;
}

export function analyticsCalibration(search: string) {
  return apiGet<{
    model: {
      buckets: {
        key: string;
        n: number;
        meanP: number;
        hitRate: number | null;
        gap: number | null;
        lowSample: boolean;
      }[];
    };
    market: {
      buckets: {
        key: string;
        n: number;
        meanP: number;
        hitRate: number | null;
        gap: number | null;
        lowSample: boolean;
      }[];
    };
  }>(`/api/v1/analytics/calibration?${search}`);
}

export function analyticsGate(search: string) {
  return apiGet<{
    banner: string;
    recordedGates: number[];
    actions: AnalyticsOverviewDto['sports'];
    flipTakes: AnalyticsOverviewDto['sports'][number];
    cutoffs: (AnalyticsOverviewDto['sports'][number] & { cutoff: number })[];
  }>(`/api/v1/analytics/gate-lens?${search}`);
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

// Auth. Pre-login endpoints have no session yet, so they send no CSRF token;
// signed-in endpoints below ride apiGet/apiPost/apiSend, which add it.
export type AuthLoginBody =
  | { email: string; password: string; next?: string }
  | { email: string; challengeSession: string; newPassword: string; next?: string }
  | { email: string; challengeSession: string; totpCode: string; next?: string };

async function authPost<T>(path: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new ApiError(0, 'NETWORK', error instanceof Error ? error.message : 'The network request failed.', null);
  }
  return parse(response) as Promise<T>;
}

export function authRegister(body: { email: string; password: string; displayName?: string }) {
  return authPost<AuthOkDto>('/auth/api/register', body);
}

export function authConfirm(body: { email: string; code: string }) {
  return authPost<AuthOkDto>('/auth/api/confirm', body);
}

export function authResend(body: { email: string }) {
  return authPost<AuthOkDto>('/auth/api/resend-code', body);
}

export function authLogin(body: AuthLoginBody) {
  return authPost<LoginSuccessDto | LoginChallengeDto>('/auth/api/login', body);
}

export function authForgot(body: { email: string }) {
  return authPost<AuthOkDto>('/auth/api/forgot', body);
}

export function authReset(body: { email: string; code: string; password: string }) {
  return authPost<AuthOkDto>('/auth/api/reset', body);
}

export function fetchMe() {
  return apiGet<AuthMeDto>('/auth/api/me');
}

export function updateMe(displayName: string) {
  return apiSend<AuthMeDto>('PATCH', '/auth/api/me', { displayName });
}

export async function uploadAvatar(image: Blob) {
  const type = image.type === 'image/png' || image.type === 'image/webp' ? image.type : 'image/jpeg';
  let response: Response;
  try {
    response = await fetch('/auth/api/me/avatar', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': type,
        'X-CSRF-Token': csrf,
      },
      body: image,
    });
  } catch (error) {
    throw new ApiError(0, 'NETWORK', error instanceof Error ? error.message : 'The network request failed.', null);
  }
  return parse(response) as Promise<AuthMeDto>;
}

export function removeAvatar() {
  return apiDelete<AuthMeDto>('/auth/api/me/avatar');
}

export function changePassword(body: { currentPassword: string; newPassword: string }) {
  return apiPost<AuthOkDto>('/auth/api/change-password', body);
}

export function mfaSetup() {
  return apiPost<MfaSetupDto>('/auth/api/mfa/setup', {});
}

export function mfaVerifySetup(code: string) {
  return apiPost<AuthOkDto>('/auth/api/mfa/verify-setup', { code });
}

export function mfaDisable(body: { currentPassword: string }) {
  return apiPost<AuthOkDto>('/auth/api/mfa/disable', body);
}
