export class RunCancelled extends Error {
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

export function configureRun(next: { sink?: Sink; signal?: AbortSignal }) {
  sink = next.sink ?? defaultSink;
  signal = next.signal;
}

export function resetRun() {
  sink = defaultSink;
  signal = undefined;
}

export function info(message: string, extra?: Omit<RunNote, 'level' | 'message'>) {
  sink({ level: 'info', message, ...extra });
}

export function problem(message: string, extra?: Omit<RunNote, 'level' | 'message'>) {
  sink({ level: 'error', message, ...extra });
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
