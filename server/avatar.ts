export const MAX_AVATAR_BYTES = 96 * 1024;

type AvatarType = 'image/jpeg' | 'image/png' | 'image/webp';

export type AvatarImage = {
  type: AvatarType;
  bytes: Buffer;
};

/** Accept only a small JPEG, PNG, or WebP whose bytes match the declared type. */
export function readAvatar(contentType: string | undefined, bytes: Buffer): AvatarImage | null {
  if (bytes.length === 0 || bytes.length > MAX_AVATAR_BYTES) return null;
  const declared = contentType?.split(';')[0]?.trim().toLowerCase();
  if (declared === 'image/jpeg' && isJpeg(bytes)) return { type: declared, bytes };
  if (declared === 'image/png' && isPng(bytes)) return { type: declared, bytes };
  if (declared === 'image/webp' && isWebp(bytes)) return { type: declared, bytes };
  return null;
}

function isJpeg(bytes: Buffer): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isPng(bytes: Buffer): boolean {
  return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
}

function isWebp(bytes: Buffer): boolean {
  return (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}
