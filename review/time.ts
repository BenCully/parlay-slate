export function stampIso(now = new Date()) {
  return now.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function fileStamp(now = new Date()) {
  return stampIso(now).replace(/[-:]/g, '');
}
