class RunCancelled extends Error {
  constructor() {
    super('The run was cancelled.');
    this.name = 'RunCancelled';
  }
}

export type RunNote = {
  level: 'info' | 'error';
  message: string;
  stage?: string;
  sport?: string;
  league?: string;
  completed?: number;
  total?: number;
};

type Sink = (note: RunNote) => void;

const defaultSink: Sink = (note) => {
  if (!note.message) return;
  if (note.level === 'error') console.error(note.message);
  else console.log(note.message);
};

let sink: Sink = defaultSink;
let signal: AbortSignal | undefined;
let startedAt = 0;
let lastNoteKey = '';

export function configureRun(next: { sink?: Sink; signal?: AbortSignal }) {
  sink = next.sink ?? defaultSink;
  signal = next.signal;
  startedAt = Date.now();
  lastNoteKey = '';
}

export function resetRun() {
  sink = defaultSink;
  signal = undefined;
  startedAt = 0;
  lastNoteKey = '';
}

/** Milliseconds since the active run was configured. Progress notes carry this
 *  elapsed figure in their message text, so web/server consumers keep the
 *  existing event shape (R18). */
export function runElapsedMs() {
  return startedAt ? Date.now() - startedAt : 0;
}

/** `12s`, or `1m05s` past a minute. */
export function formatElapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (!minutes) return `${seconds}s`;
  return `${minutes}m${String(rest).padStart(2, '0')}s`;
}

function emit(note: RunNote) {
  // Repeated provider notes (the same sentence right after itself) are shown
  // once per run of repeats instead of filling the log (R18).
  const key = [note.level, note.message, note.stage ?? '', note.sport ?? '', note.league ?? ''].join('\0');
  if (key === lastNoteKey) return;
  lastNoteKey = key;
  sink(note);
}

export function info(message: string, extra?: Omit<RunNote, 'level' | 'message'>) {
  emit({ level: 'info', message, ...extra });
}

export function problem(message: string, extra?: Omit<RunNote, 'level' | 'message'>) {
  emit({ level: 'error', message, ...extra });
}

export function runSignal() {
  return signal;
}

export function throwIfStopped() {
  if (signal?.aborted) throw new RunCancelled();
}

export function rethrowIfStopped(error: unknown): void {
  if (signal?.aborted || (error instanceof Error && error.name === 'RunCancelled')) throw new RunCancelled();
}

export function isCancelled(error: unknown) {
  return error instanceof RunCancelled || (error instanceof Error && error.name === 'RunCancelled');
}

/** Timeout signal that also ends when the active run is cancelled. */
export function linkedTimeout(ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  if (signal.aborted) return signal;
  return AbortSignal.any([signal, timeout]);
}
