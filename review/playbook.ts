import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { DataPaths } from '../core/paths.js';
import { openReview } from './import.js';

export async function writePlaybook(paths: DataPaths, out: string | null) {
  const db = openReview(paths);
  if (!db) throw new Error('Review storage is unavailable.');
  const lessons = db.all<{
    title: string;
    status: string;
    category: string;
    target_area: string;
    body: string;
    applied_ref: string | null;
  }>('SELECT title, status, category, target_area, body, applied_ref FROM improvement_lessons ORDER BY status, title');
  const groups = ['open', 'validated', 'applied', 'rejected'];
  const lines = ['# Playbook', ''];
  for (const status of groups) {
    lines.push(`## ${status.charAt(0).toUpperCase()}${status.slice(1)}`, '');
    const rows = lessons.filter((lesson) => lesson.status === status);
    if (!rows.length) {
      lines.push('None.', '');
      continue;
    }
    for (const lesson of rows) {
      lines.push(
        `### ${lesson.title}`,
        '',
        lesson.body,
        '',
        `Category: ${lesson.category}. Target: ${lesson.target_area}.`,
      );
      if (lesson.applied_ref) lines.push(`Applied: ${lesson.applied_ref}.`);
      lines.push('');
    }
  }
  const file = out ?? `${paths.review}/PLAYBOOK.md`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${lines.join('\n')}\n`);
  return file;
}
