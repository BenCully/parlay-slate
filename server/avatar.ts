export const MAX_AVATAR_BYTES = 96 * 1024;

type AvatarType = 'image/jpeg' | 'image/png' | 'image/webp';

export type AvatarImage = {
  type: AvatarType;
  bytes: Buffer;
};

const PNG_TEXT = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

/**
 * Accept only a small JPEG, PNG, or WebP whose bytes match the declared type.
 * EXIF, XMP, and text chunks are removed first. A phone photo can carry GPS,
 * and the stored bytes are served to every signed-in account.
 */
export function readAvatar(contentType: string | undefined, bytes: Buffer): AvatarImage | null {
  if (bytes.length === 0 || bytes.length > MAX_AVATAR_BYTES) return null;
  const declared = contentType?.split(';')[0]?.trim().toLowerCase();
  if (declared !== 'image/jpeg' && declared !== 'image/png' && declared !== 'image/webp') return null;
  const stripped =
    declared === 'image/jpeg'
      ? stripJpegMetadata(bytes)
      : declared === 'image/png'
        ? stripPngMetadata(bytes)
        : stripWebpMetadata(bytes);
  if (!stripped || stripped.length === 0 || stripped.length > MAX_AVATAR_BYTES) return null;
  return { type: declared, bytes: stripped };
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

/** Drop APP1–APP15 (EXIF, XMP, ICC). A file that is not a segment stream is rejected. */
function stripJpegMetadata(bytes: Buffer): Buffer | null {
  if (!isJpeg(bytes)) return null;
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
  let i = 2;
  let changed = false;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    while (i < bytes.length && bytes[i] === 0xff) i += 1;
    if (i >= bytes.length) return null;
    const marker = bytes[i] as number;
    const markerAt = i;
    i += 1;
    if (marker === 0xd9) {
      parts.push(Buffer.from([0xff, 0xd9]));
      if (!changed && markerAt + 1 === bytes.length) return bytes;
      return Buffer.concat(parts);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      parts.push(Buffer.from([0xff, marker]));
      continue;
    }
    if (i + 2 > bytes.length) return null;
    const length = bytes.readUInt16BE(i);
    if (length < 2 || i + length > bytes.length) return null;
    if (marker === 0xda) {
      parts.push(Buffer.from([0xff, marker]));
      parts.push(bytes.subarray(i));
      return changed ? Buffer.concat(parts) : bytes;
    }
    if (marker >= 0xe1 && marker <= 0xef) changed = true;
    else parts.push(bytes.subarray(markerAt - 1, i + length));
    i += length;
  }
  return null;
}

/** Drop text and EXIF chunks. Critical chunks stay, including their existing CRCs. */
function stripPngMetadata(bytes: Buffer): Buffer | null {
  if (!isPng(bytes)) return null;
  const parts: Buffer[] = [bytes.subarray(0, 8)];
  let i = 8;
  let changed = false;
  let ended = false;
  while (i + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(i);
    const type = bytes.toString('ascii', i + 4, i + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    const chunkEnd = i + 12 + length;
    if (length > bytes.length || chunkEnd > bytes.length) return null;
    if (PNG_TEXT.has(type)) changed = true;
    else parts.push(bytes.subarray(i, chunkEnd));
    i = chunkEnd;
    if (type === 'IEND') {
      ended = true;
      break;
    }
  }
  if (!ended) return null;
  if (i !== bytes.length) changed = true;
  if (!changed) return bytes;
  return Buffer.concat(parts);
}

/** Drop EXIF and XMP chunks and clear those flags on a VP8X header. */
function stripWebpMetadata(bytes: Buffer): Buffer | null {
  if (!isWebp(bytes)) return null;
  const kept: Buffer[] = [];
  let i = 12;
  let changed = false;
  let vp8x = -1;
  while (i < bytes.length) {
    if (i + 8 > bytes.length) return null;
    const fourcc = bytes.toString('ascii', i, i + 4);
    const size = bytes.readUInt32LE(i + 4);
    const next = i + 8 + size + (size % 2);
    if (size > bytes.length || next > bytes.length) return null;
    if (fourcc === 'EXIF' || fourcc === 'XMP ') changed = true;
    else {
      if (fourcc === 'VP8X') vp8x = kept.length;
      kept.push(bytes.subarray(i, next));
    }
    i = next;
  }
  if (vp8x >= 0) {
    const chunk = kept[vp8x];
    const flags = chunk?.[8] ?? 0;
    if (chunk && chunk.length >= 9 && (flags & 0x0c) !== 0) {
      const copy = Buffer.from(chunk);
      copy[8] = flags & ~0x0c;
      kept[vp8x] = copy;
      changed = true;
    }
  }
  if (!changed) return bytes;
  const body = Buffer.concat(kept);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}
