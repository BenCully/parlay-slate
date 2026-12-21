export type ActorAvatar = {
  type: 'image/jpeg' | 'image/png' | 'image/webp';
  bytes: Buffer;
};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Keep only a small image whose bytes match the declared type. */
export function actorAvatar(type: string | null | undefined, bytes: Uint8Array | null | undefined): ActorAvatar | null {
  if (!type || !bytes || bytes.length === 0 || bytes.length > 96 * 1024) return null;
  const body = Buffer.from(bytes);
  if (type === 'image/jpeg' && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return { type, bytes: body };
  if (type === 'image/png' && body.length >= 8 && body.subarray(0, 8).equals(PNG)) return { type, bytes: body };
  if (
    type === 'image/webp' &&
    body.length >= 12 &&
    body.subarray(0, 4).toString('ascii') === 'RIFF' &&
    body.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { type, bytes: body };
  }
  return null;
}
