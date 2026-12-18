// Autojev tail-jev transport (split out of judge.ts for the file-size budget).
// One systemone question per decide() call, sent to AUTOJEV_URL with
// AUTOJEV_API_KEY as a bearer token. A noul answer is the yes probability.
// Split from judge.ts in R19; judge.ts re-exports assertTailnetBase from here
// so existing imports keep working.
import dnsPromises from 'node:dns/promises';
import { isIP } from 'node:net';
import { envValue } from '../core/env.js';
import { assertNetworkAllowed } from '../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../core/progress.js';
import { isTailnetAddress } from '../intelligence/url-guard.js';
import { scrubText } from '../scripts/scrub.js';
import { type DecisionCacheParts, readDecisionCache, validDecideResponse, writeDecisionCache } from './cache.js';
import { type DecisionUsage, recordProviderRequest, usageOf } from './telemetry.js';

export type DecideResponse = {
  options: string[];
  probabilities: number[];
  choice: string;
  providerModel?: string | null;
  usage?: DecisionUsage | null;
  providerConfidence?: number | null;
  /** True when this answer came from the exact decision cache (R19). Internal:
   *  loops zero executionMs and leave the breaker untouched on a hit. */
  cacheHit?: boolean;
};

const TAILNET_REJECTED = 'AUTOJEV_URL must be an http(s) tailnet address with no username.';

type TailnetLookup = (hostname: string) => Promise<ReadonlyArray<{ address: string }>>;

/** Reject a public address, including IPv4-mapped and NAT64 forms. A Tailscale name that does not resolve yet is kept. The URL is not included in the error. */
export async function assertTailnetBase(
  raw: string,
  resolve: TailnetLookup = (host) => dnsPromises.lookup(host, { all: true, verbatim: true }),
) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(TAILNET_REJECTED);
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
    throw new Error(TAILNET_REJECTED);
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    if (!isTailnetAddress(host)) throw new Error(TAILNET_REJECTED);
    return raw.replace(/\/+$/, '');
  }
  try {
    const rows = await resolve(host);
    if (rows.some((row) => !isTailnetAddress(row.address))) throw new Error(TAILNET_REJECTED);
  } catch (error) {
    if (error instanceof Error && error.message === TAILNET_REJECTED) throw error;
    if (!host.endsWith('.ts.net') && host.includes('.')) throw new Error(TAILNET_REJECTED);
  }
  return raw.replace(/\/+$/, '');
}

async function autojevConfig() {
  assertNetworkAllowed('autojev');
  const configured = envValue('AUTOJEV_URL');
  if (!configured) throw new Error('Set AUTOJEV_URL in .env before using model=tail-jev.');
  const key = envValue('AUTOJEV_API_KEY');
  if (!key) throw new Error('Set AUTOJEV_API_KEY in .env before using model=tail-jev.');
  const base = await assertTailnetBase(configured);
  const url = base.endsWith('/systemone') ? base : `${base}/systemone`;
  return { url, key };
}

export async function decide(body: {
  kind: 'noul' | 'choice';
  state: unknown;
  question: string;
  options?: readonly string[];
  criteria?: Record<string, string>;
  /** Prompt version for the decision-cache key, owned by judge.ts. */
  promptVersion: string;
  /** Cache-key extras the loops know (R19): the claim/item id plus the gate
   *  options that affect interpretation of this one question's answer. */
  cache?: { id?: string | null; minConfidence?: number | null; topK?: number | null; minRelevance?: number | null };
  telemetry?: { stage: string; league?: string | null; sport?: string | null; itemCount?: number; claimCount?: number };
}) {
  const options = body.options ? [...body.options] : [];
  if (body.kind === 'choice' && options.length < 2) throw new Error('Autojev choice needs at least two options.');
  const criteria = body.criteria ?? Object.fromEntries(options.map((option) => [option, option]));
  const questions = {
    answer:
      body.kind === 'noul'
        ? { type: 'noul', instructions: body.question }
        : { type: 'choice', instructions: body.question, criteria },
  };
  // Telemetry starts at the fetch (R18): config failures below made no
  // provider request and are not recorded. One request, one record, whether
  // it succeeded, failed, answered with an unusable payload, or hit the
  // exact decision cache (R19, recorded as a hit, never chargeable).
  const started = Date.now();
  const record = (
    success: boolean,
    meta?: { providerModel?: string | null; usage?: DecisionUsage | null },
    cacheState: 'miss' | 'hit' | 'bypass' = 'miss',
    durationMs = Date.now() - started,
  ) => {
    recordProviderRequest({
      provider: 'tail-jev',
      model: meta?.providerModel ?? null,
      stage: body.telemetry?.stage ?? 'verify',
      league: body.telemetry?.league ?? null,
      sport: body.telemetry?.sport ?? null,
      itemCount: body.telemetry?.itemCount ?? 0,
      claimCount: body.telemetry?.claimCount ?? 0,
      durationMs,
      inputTokens: meta?.usage?.inputTokens ?? null,
      outputTokens: meta?.usage?.outputTokens ?? null,
      success,
      cacheState,
    });
  };
  // Exact decision cache (R19), checked before any config or network step:
  // a hit needs no endpoint at all. Only the validated response is stored,
  // after asDecide succeeds below, so failures never become entries.
  const cacheParts: DecisionCacheParts = {
    provider: 'tail-jev',
    promptVersion: body.promptVersion,
    kind: `decide:${body.kind}`,
    question: body.question,
    criteria,
    options: body.kind === 'choice' ? options : null,
    state: body.state,
    id: body.cache?.id ?? null,
    minConfidence: body.cache?.minConfidence ?? null,
    topK: body.cache?.topK ?? null,
    minRelevance: body.cache?.minRelevance ?? null,
  };
  const lookup = await readDecisionCache<DecideResponse>(cacheParts);
  if (lookup.state === 'hit') {
    const stored = validDecideResponse(lookup.payload, body.kind === 'noul' ? ['true', 'false'] : options);
    if (stored) {
      record(true, { providerModel: lookup.providerModel, usage: null }, 'hit', 0);
      return { ...stored, providerModel: lookup.providerModel ?? stored.providerModel, usage: null, cacheHit: true };
    }
  }
  const cacheState = lookup.state === 'bypass' ? ('bypass' as const) : ('miss' as const);
  const { url, key } = await autojevConfig();
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ state: body.state, questions }),
      signal: linkedTimeout(120_000),
    });
  } catch (error) {
    record(false, undefined, cacheState);
    rethrowIfStopped(error);
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') throw new Error('Autojev decide timed out.');
    throw new Error('Autojev decide failed. The tailnet server did not answer.');
  }
  const text = await response.text();
  let payload: unknown = {};
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = { error: { message: text.slice(0, 300) } };
    }
  }
  const meta = providerMeta(payload, {});
  if (response.status === 401) {
    record(false, meta, cacheState);
    throw new Error('Autojev rejected AUTOJEV_API_KEY.');
  }
  if (!response.ok) {
    record(false, meta, cacheState);
    // Scrub the endpoint, the key, and any bearer or query credentials before
    // this message reaches stderr or a board note (R11).
    throw new Error(`Autojev decide failed: ${scrubText(errorMessage(payload) ?? `HTTP ${response.status}`)}`);
  }
  try {
    const result = asDecide(body.kind, options, payload);
    record(true, result, cacheState);
    await writeDecisionCache(
      cacheParts,
      {
        options: result.options,
        probabilities: result.probabilities,
        choice: result.choice,
        providerModel: result.providerModel ?? null,
        usage: result.usage ?? null,
        providerConfidence: result.providerConfidence ?? null,
      },
      result.providerModel ?? null,
    );
    return result;
  } catch (error) {
    record(false, meta, cacheState);
    throw error;
  }
}

function errorMessage(payload: unknown) {
  if (!payload || typeof payload !== 'object') return undefined;
  const body = payload as { error?: { message?: unknown } | string; message?: unknown };
  if (typeof body.error === 'string') return body.error;
  if (body.error && typeof body.error === 'object' && typeof body.error.message === 'string') return body.error.message;
  if (typeof body.message === 'string') return body.message;
  return undefined;
}

/** Provider-level metadata: the returned model version, token usage, and a
 *  separate confidence field on a choice answer. All optional; a provider that
 *  does not send them leaves nulls (R13). */
function providerMeta(payload: unknown, answer: { confidence?: unknown }) {
  const body = payload as { model?: unknown } | null;
  const providerModel = typeof body?.model === 'string' && body.model.trim() ? body.model.trim() : null;
  const usage = usageOf((payload as { usage?: unknown } | null)?.usage);
  const providerConfidence =
    typeof answer.confidence === 'number' && Number.isFinite(answer.confidence) ? answer.confidence : null;
  return { providerModel, usage, providerConfidence };
}

function asDecide(kind: 'noul' | 'choice', options: string[], payload: unknown): DecideResponse {
  const answer = readAnswer(payload);
  const base = kind === 'noul' ? noulResult(answer) : choiceResult(options, answer);
  return { ...base, ...providerMeta(payload, answer) };
}

function readAnswer(payload: unknown) {
  if (!payload || typeof payload !== 'object') throw new Error('Autojev decide returned an unexpected payload.');
  const answers = (payload as { answers?: unknown }).answers;
  if (!answers || typeof answers !== 'object') throw new Error('Autojev decide returned no answer.');
  const answer = (answers as { answer?: unknown }).answer;
  if (!answer || typeof answer !== 'object') throw new Error('Autojev decide returned no answer.');
  return answer as {
    noul?: unknown;
    choice?: unknown;
    probabilities?: unknown;
    confidence?: unknown;
  };
}

function noulResult(answer: { noul?: unknown }): DecideResponse {
  const yes = answer.noul;
  // A probability outside [0,1] is a contract failure, not a clamp (R10).
  if (typeof yes !== 'number' || !Number.isFinite(yes) || yes < 0 || yes > 1) {
    throw new Error('Autojev noul response did not include a probability between 0 and 1.');
  }
  return {
    options: ['true', 'false'],
    probabilities: [yes, 1 - yes],
    choice: yes >= 0.5 ? 'true' : 'false',
  };
}

/** Rounding slack for a provider that rounds each probability to a few places. */
const PROBABILITY_TOLERANCE = 0.01;

function choiceResult(options: string[], answer: { choice?: unknown; probabilities?: unknown }): DecideResponse {
  const raw = answer.probabilities;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Autojev decide returned probabilities that do not match the options.');
  }
  const map = raw as Record<string, unknown>;
  for (const key of Object.keys(map)) {
    if (!options.includes(key)) throw new Error(`Autojev decide returned an unknown option: ${key}`);
  }
  const probabilities = options.map((option) => {
    const value = map[option];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new Error('Autojev decide returned probabilities that do not match the options.');
    }
    return value;
  });
  const mass = probabilities.reduce((sum, value) => sum + value, 0);
  if (Math.abs(mass - 1) > PROBABILITY_TOLERANCE) {
    throw new Error(`Autojev decide probabilities sum to ${mass.toFixed(4)}, not 1 within ${PROBABILITY_TOLERANCE}.`);
  }
  if (typeof answer.choice !== 'string' || !options.includes(answer.choice)) {
    throw new Error('Autojev decide returned a choice outside the options.');
  }
  const chosen = probabilities[options.indexOf(answer.choice)];
  if (chosen == null) throw new Error('Autojev decide returned a choice outside the options.');
  const best = Math.max(...probabilities);
  // The choice must agree with the highest probability, ties allowed.
  if (chosen + 1e-6 < best) {
    throw new Error('Autojev decide chose an option that is not the highest probability.');
  }
  return { options, probabilities, choice: answer.choice };
}

export function yesProbability(result: DecideResponse) {
  const index = result.options.indexOf('true');
  if (index < 0) throw new Error('Autojev noul response did not include true.');
  const value = result.probabilities[index];
  if (value == null) throw new Error('Autojev noul response did not include a probability for true.');
  return value;
}

export function probabilityMap<V extends string>(result: DecideResponse, verdicts: readonly V[]): Record<V, number> {
  return Object.fromEntries(
    verdicts.map((verdict) => [verdict, result.probabilities[result.options.indexOf(verdict)]]),
  ) as Record<V, number>;
}

export function verdictOf<V extends string>(choice: string, verdicts: readonly V[]): V {
  if (verdicts.includes(choice as V)) return choice as V;
  throw new Error(`Autojev returned an unknown verdict: ${choice}`);
}
