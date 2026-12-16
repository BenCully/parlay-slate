import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ParlayAnalysisDto, ParlayRecordDto, ParlaySlipDto } from '../shared/contracts.js';

export function newSlipId() {
  return `slip_${randomBytes(8).toString('hex')}`;
}

export function newLegId() {
  return `leg_${randomBytes(4).toString('hex')}`;
}

function fileFor(dir: string, slipId: string) {
  if (!/^slip_[a-f0-9]{16}$/.test(slipId)) throw new Error('That slip id is not valid.');
  return join(dir, `${slipId}.json`);
}

async function writeAtomic(file: string, body: unknown) {
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(body));
  await rename(temp, file);
}

export async function saveSlip(dir: string, record: ParlayRecordDto) {
  await mkdir(dir, { recursive: true });
  await writeAtomic(fileFor(dir, record.slip.slipId), record);
  return record;
}

export async function readSlip(dir: string, slipId: string): Promise<ParlayRecordDto | null> {
  try {
    const raw = await readFile(fileFor(dir, slipId), 'utf8');
    const body = JSON.parse(raw) as ParlayRecordDto;
    if (!body?.slip?.slipId) return null;
    return body;
  } catch {
    return null;
  }
}

export async function deleteSlip(dir: string, slipId: string) {
  try {
    await unlink(fileFor(dir, slipId));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

export async function listSlips(
  dir: string,
  limit = 100,
): Promise<{ slip: ParlaySlipDto; analysis: ParlayAnalysisDto | null }[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const records: ParlayRecordDto[] = [];
  for (const name of names) {
    if (!name.endsWith('.json') || name.includes('.tmp')) continue;
    const slipId = name.slice(0, -'.json'.length);
    const record = await readSlip(dir, slipId);
    if (record) records.push(record);
  }
  records.sort((left, right) => right.slip.updatedAt.localeCompare(left.slip.updatedAt));
  return records.slice(0, limit);
}
