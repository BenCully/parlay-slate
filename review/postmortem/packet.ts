import { scrubText } from '../../scripts/scrub.js';
import { LEGACY_POLICY } from '../../shared/risk.js';
import type { DiagnosticTag } from '../diagnostics.js';

export type PacketLeg = {
  legId: string;
  selection: string;
  action: string;
  result: string;
  price: number | null;
  implied: number | null;
  fair: number | null;
  confidence: number | null;
  rationale: string;
  warning: string | null;
};

export type CritiquePacket = {
  model: string | null;
  gates: { rerankMin: number; topK: number; verifyMin: number; favoriteMin: number };
  tags: { tag: string; severity: string; evidence: string; legIds: string[] }[];
  legs: PacketLeg[];
  lessons: { title: string; status: string }[];
};

export function scrubPacketText(text: string) {
  return scrubText(text)
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/apiKey/gi, '')
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, '')
    .replace(/@/g, '')
    .slice(0, 600);
}

export function buildPacket(input: {
  model?: string | null;
  gates?: { rerankMin: number; topK: number; verifyMin: number; favoriteMin: number };
  tags: DiagnosticTag[];
  legs: PacketLeg[];
  lessons?: { title: string; status: string }[];
}): CritiquePacket {
  const gates = input.gates ?? {
    rerankMin: LEGACY_POLICY.rerankMin,
    topK: LEGACY_POLICY.rerankTopK,
    verifyMin: LEGACY_POLICY.verifyMin,
    favoriteMin: LEGACY_POLICY.minImplied,
  };
  return {
    model: input.model ?? null,
    gates,
    tags: input.tags.map((tag) => ({
      tag: tag.tag,
      severity: tag.severity,
      evidence: scrubPacketText(tag.evidence),
      legIds: tag.legIds,
    })),
    legs: input.legs.slice(0, 60).map((leg) => ({
      ...leg,
      selection: scrubPacketText(leg.selection),
      rationale: scrubPacketText(leg.rationale),
      warning: leg.warning ? scrubPacketText(leg.warning) : null,
    })),
    lessons: (input.lessons ?? []).slice(0, 20),
  };
}
