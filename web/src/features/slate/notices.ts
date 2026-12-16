/** Provenance and source notes stay in Data notes. Anything else stays visible. */
export function isRoutineNotice(text: string) {
  return /^records:|^times:|not recorded|stored decision text|odds saved|saved book prices|frozen backtest|configured source|evidence may be current|evidence may be newer|which books answered/i.test(
    text,
  );
}

export function splitWarnings(warnings: readonly string[]) {
  return {
    critical: warnings.filter((warning) => !isRoutineNotice(warning)),
    all: warnings,
  };
}
