import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { resolveDataPaths } from '../core/paths.js';
import { scrubError } from './scrub.js';
import { backupDb } from '../review/backup.js';
import { importAll, openReview } from '../review/import.js';
import { exportRows } from '../review/repo/export.js';

const USAGE = `Usage: npm run review -- <command> [options]

Commands:
  import [--dry-run]              Index saved slates into the review database
  export --format csv|jsonl [--out file]
  backup [--gzip] [--print-path]  Snapshot the database. --print-path prints only the absolute path
  fetch [--run id] [--since YYYY-MM-DD]
  report [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--model jev|tail-jev] [--sport name]
  playbook [--out file]
  rebuild-analytics              Rebuild hit-ratio facts from graded legs

PARLAY_REVIEW_DB overrides the database file. PARLAY_REVIEW_DB=0 turns ingest off.
`;

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    process.stdout.write(USAGE);
    return;
  }
  const command = args[0];
  const flags = readFlags(args.slice(1));
  const paths = resolveDataPaths();
  if (command === 'import') {
    const db = openReview(paths);
    if (!db) throw new Error('Review storage is unavailable.');
    const report = await importAll(paths, db, { dryRun: flags.has('dry-run') });
    console.log(
      `imported ${report.imported} / unchanged ${report.unchanged} / invalid ${report.invalid} / legacy-only ${report.legacyOnly}`,
    );
    return;
  }
  if (command === 'export') {
    const format = flags.get('format');
    if (format !== 'csv' && format !== 'jsonl') throw new Error('export needs --format csv or --format jsonl.');
    const db = openReview(paths);
    if (!db) throw new Error('Review storage is unavailable.');
    const body = format === 'jsonl' ? toJsonl(exportRows(db)) : toCsv(exportRows(db).legs);
    const out = flags.get('out');
    if (out) {
      const file = isAbsolute(out) ? out : resolve(out);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, body);
      return;
    }
    process.stdout.write(body);
    return;
  }
  if (command === 'backup') {
    const db = openReview(paths);
    if (!db) throw new Error('Review storage is unavailable.');
    const result = await backupDb(db, paths, { gzip: flags.has('gzip'), quick: false });
    if (flags.has('print-path')) {
      process.stdout.write(`${result.path}\n`);
      return;
    }
    console.log(`backed up ${result.path} (${result.bytes} bytes, integrity ${result.integrity})`);
    return;
  }
  if (command === 'rebuild-analytics') {
    const db = openReview(paths);
    if (!db) throw new Error('Review storage is unavailable.');
    const { rebuildAll } = await import('../review/analytics/facts.js');
    rebuildAll(db);
    console.log('rebuilt analytics facts');
    return;
  }
  if (command === 'fetch' || command === 'report' || command === 'playbook') {
    const { runReviewCommand } = await import('../review/commands.js');
    await runReviewCommand(command, flags, paths);
    return;
  }
  throw new Error(`Unknown review command "${command}".\n${USAGE}`);
}

function readFlags(args: string[]) {
  const flags = new Map<string, string>();
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index] ?? '';
    if (!token.startsWith('--')) continue;
    const name = token.slice(2);
    const next = args[index + 1];
    if (next == null || next.startsWith('--')) flags.set(name, 'true');
    else {
      flags.set(name, next);
      index += 1;
    }
  }
  return flags;
}

function toJsonl(rows: {
  legs: Record<string, unknown>[];
  lessons: Record<string, unknown>[];
  overrides: Record<string, unknown>[];
  notes: Record<string, unknown>[];
}) {
  const lines = [
    ...rows.legs.map((row) => JSON.stringify({ kind: 'leg', ...row })),
    ...rows.lessons.map((row) => JSON.stringify({ kind: 'lesson', ...row })),
    ...rows.overrides.map((row) => JSON.stringify({ kind: 'override', ...row })),
    ...rows.notes.map((row) => JSON.stringify({ kind: 'note', ...row })),
  ];
  return lines.length ? `${lines.join('\n')}\n` : '';
}

function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0] ?? {});
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((header) => csvCell(row[header])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function csvCell(value: unknown) {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

main().catch((error: unknown) => {
  console.error(scrubError(error, 'Review command failed.'));
  process.exitCode = 1;
});
