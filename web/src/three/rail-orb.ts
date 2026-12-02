/** Clear glass, then one step of the neon rainbow on each touch. */
export const RAIL_ORB_TINTS = [
  { name: 'glass', hex: null },
  { name: 'magenta', hex: '#ff2bd6' },
  { name: 'red', hex: '#ff3355' },
  { name: 'orange', hex: '#ff7a18' },
  { name: 'yellow', hex: '#ffe14a' },
  { name: 'lime', hex: '#c8ff3d' },
  { name: 'green', hex: '#2dff8a' },
  { name: 'cyan', hex: '#2ee7ff' },
  { name: 'blue', hex: '#4d6bff' },
  { name: 'violet', hex: '#c44dff' },
] as const;

/** The untinted glass body. Neon steps only stain this. */
export const RAIL_GLASS = '#f3f7fa';

export function nextOrbTint(index: number) {
  if (!Number.isInteger(index) || index < 0) return 1;
  return (index + 1) % RAIL_ORB_TINTS.length;
}

export function orbTintHex(index: number) {
  return RAIL_ORB_TINTS[index]?.hex ?? RAIL_GLASS;
}

export function orbTintName(index: number) {
  return RAIL_ORB_TINTS[index]?.name ?? 'glass';
}
