import type { DataPaths } from '../core/paths.js';

/** Filled in by the grading and playbook phases. The CLI already accepts the flags. */
export async function runReviewCommand(command: 'fetch' | 'report' | 'playbook', _flags: Map<string, string>, _paths: DataPaths) {
  throw new Error(`Review ${command} is not available yet.`);
}
