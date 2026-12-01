export function clamp01(value: number) {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function easeOutCubic(value: number) {
  const t = clamp01(value);
  return 1 - (1 - t) ** 3;
}

export function easeOutQuart(value: number) {
  const t = clamp01(value);
  return 1 - (1 - t) ** 4;
}

/** Move toward `target` at a constant rate. Finishes exactly, no per-frame allocation. */
export function approach(current: number, target: number, dt: number, rate: number) {
  const delta = target - current;
  const step = Math.abs(rate) * dt;
  if (Math.abs(delta) <= step) return target;
  return current + Math.sign(delta) * step;
}
