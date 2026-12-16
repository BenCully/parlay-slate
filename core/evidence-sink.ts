import { scrubText } from '../scripts/scrub.js';

export type EvidenceLine = { decisionId: string; evidence: string };

let capture: EvidenceLine[] | null = null;

/** Start collecting take/lean evidence for the history side file. Nested calls reset the buffer. */
export function beginEvidenceCapture() {
  capture = [];
}

export function noteEvidence(decisionId: string, action: string, evidence: string | null | undefined) {
  if (!capture || !evidence) return;
  if (action !== 'take' && action !== 'lean') return;
  const text = scrubText(evidence)
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/apiKey/gi, '')
    .trim();
  if (!text) return;
  capture.push({ decisionId, evidence: text });
}

export function takeEvidenceCapture() {
  const lines = capture ?? [];
  capture = null;
  return lines;
}
