import type { FastifyInstance } from 'fastify';
import { join } from 'node:path';
import {
  AnalyzeSlipRequestSchema,
  ParlayAnalysisSchema,
  ParlayListSchema,
  ParlayRecordSchema,
  ParlaySlipSchema,
  ResolveSlipRequestSchema,
  type AnalyzeSlipRequest,
  type ApiError,
  type ResolveSlipRequest,
} from '../shared/contracts.js';
import { fakeAnalyze, fakeResolve } from '../intelligence/fake.js';
import { analyzeRecord, applyEdits, resolveText, SlipInputError } from '../intelligence/service.js';
import { deleteSlip, listSlips, readSlip, saveSlip } from '../intelligence/store.js';
import { ShareUrlError } from '../intelligence/url-guard.js';
import { scrubText } from '../scripts/scrub.js';
import { seal } from './seal.js';

type Reply = { code: (status: number) => { send: (body: unknown) => unknown } };

export function registerParlayRoutes(
  app: FastifyInstance,
  options: {
    runsDir: string;
    oddsDir: string;
    engine: 'real' | 'fake';
    apiError: (code: string, message: string, requestId: string, retryable?: boolean) => ApiError;
    requireMutation: (request: unknown, reply: unknown) => { id: string } | null;
    claimAnalyze: (sessionId: string) => boolean;
  },
) {
  const dir = join(options.runsDir, 'parlay-intelligence');

  app.post(
    '/api/v1/parlay-intelligence/resolve',
    { schema: { body: ResolveSlipRequestSchema } },
    async (request, reply) => {
      if (!options.requireMutation(request, reply)) return;
      const body = request.body as ResolveSlipRequest;
      try {
        const slip =
          options.engine === 'fake'
            ? fakeResolve(body.text)
            : await resolveText(body.text, { oddsDir: options.oddsDir });
        const saved = await saveSlip(dir, { slip, analysis: null });
        return seal(ParlaySlipSchema, saved.slip, 'parlay-slip');
      } catch (error) {
        return fail(reply, request.id, error, options.apiError);
      }
    },
  );

  app.post(
    '/api/v1/parlay-intelligence/analyze',
    { schema: { body: AnalyzeSlipRequestSchema } },
    async (request, reply) => {
      const session = options.requireMutation(request, reply);
      if (!session) return;
      if (!options.claimAnalyze(session.id)) {
        return reply
          .code(429)
          .send(
            options.apiError('RATE_LIMITED', 'Too many model calls. Wait an hour and try again.', request.id, true),
          );
      }
      const body = request.body as AnalyzeSlipRequest;
      const record = await readSlip(dir, body.slipId);
      if (!record)
        return reply
          .code(404)
          .send(options.apiError('SLIP_NOT_FOUND', 'That slip is not saved on this machine.', request.id));
      try {
        const edits = body.legs;
        const slip = {
          ...record.slip,
          legs: applyEdits(record.slip.legs, edits),
          updatedAt: new Date().toISOString(),
        };
        // An edit marked included: false stays on the saved slip; it is only left out of the analysis.
        const excluded = new Set(
          (edits ?? []).flatMap((edit) => (edit.included === false && edit.legId != null ? [edit.legId] : [])),
        );
        const active = edits ? slip.legs.filter((leg) => !excluded.has(leg.legId)) : slip.legs;
        const analysis =
          options.engine === 'fake'
            ? await fakeAnalyze({ ...slip, legs: active }, body.model)
            : await analyzeRecord({ ...slip, legs: active }, body.model);
        const saved = await saveSlip(dir, { slip, analysis });
        if (!saved.analysis) throw new Error('The analysis was not saved.');
        return seal(ParlayAnalysisSchema, saved.analysis, 'parlay-analysis');
      } catch (error) {
        const message = scrubText(error instanceof Error ? error.message : 'The parlay could not be analyzed.');
        if (/Set .+ in \.env/.test(message))
          return reply.code(400).send(options.apiError('MODEL_NOT_CONFIGURED', message, request.id));
        return reply.code(422).send(options.apiError('ANALYZE_FAILED', message.slice(0, 300), request.id));
      }
    },
  );

  app.delete('/api/v1/parlay-intelligence/:slipId', async (request, reply) => {
    if (!options.requireMutation(request, reply)) return;
    const { slipId } = request.params as { slipId: string };
    if (!/^slip_[a-f0-9]{16}$/.test(slipId))
      return reply
        .code(404)
        .send(options.apiError('SLIP_NOT_FOUND', 'That slip is not saved on this machine.', request.id));
    const removed = await deleteSlip(dir, slipId);
    if (!removed)
      return reply
        .code(404)
        .send(options.apiError('SLIP_NOT_FOUND', 'That slip is not saved on this machine.', request.id));
    return reply.code(204).send();
  });

  app.get('/api/v1/parlay-intelligence', async () => {
    const records = await listSlips(dir, 100);
    return seal(
      ParlayListSchema,
      {
        slips: records.map((record) => ({
          slipId: record.slip.slipId,
          book: record.slip.book,
          bookLabel: record.slip.bookLabel,
          legCount: record.slip.legs.length,
          pricedCount: record.slip.legs.filter((leg) => leg.status === 'resolved' && leg.effectiveAmericanPrice != null)
            .length,
          createdAt: record.slip.createdAt,
          updatedAt: record.slip.updatedAt,
          analyzed: record.analysis != null,
          headline: listHeadline(record),
        })),
      },
      'parlay-list',
    );
  });

  app.get('/api/v1/parlay-intelligence/:slipId', async (request, reply) => {
    const { slipId } = request.params as { slipId: string };
    if (!/^slip_[a-f0-9]{16}$/.test(slipId))
      return reply
        .code(404)
        .send(options.apiError('SLIP_NOT_FOUND', 'That slip is not saved on this machine.', request.id));
    const record = await readSlip(dir, slipId);
    if (!record)
      return reply
        .code(404)
        .send(options.apiError('SLIP_NOT_FOUND', 'That slip is not saved on this machine.', request.id));
    return seal(ParlayRecordSchema, record, 'parlay-record');
  });
}

function listHeadline(record: {
  analysis: { summary: { overallHeadline: string } } | null;
  slip: { notice: string | null; summary: { overallHeadline: string } };
}) {
  if (record.analysis) return record.analysis.summary.overallHeadline;
  if (record.slip.notice) return record.slip.notice;
  const stored = record.slip.summary.overallHeadline;
  if (stored.includes('Analyzing grades')) return 'The link did not include a readable line.';
  return stored;
}

function fail(
  reply: { code: (status: number) => { send: (body: unknown) => unknown } },
  requestId: string,
  error: unknown,
  apiError: (code: string, message: string, requestId: string) => ApiError,
) {
  if (error instanceof ShareUrlError || error instanceof SlipInputError) {
    return reply.code(400).send(apiError('BAD_LINK', error.message, requestId));
  }
  const message = scrubText(error instanceof Error ? error.message : 'That link could not be read.');
  return reply.code(422).send(apiError('RESOLVE_FAILED', message.slice(0, 300), requestId));
}
