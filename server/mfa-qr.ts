import { deflateSync } from 'node:zlib';
import qrcode from 'qrcode-generator';

const SCALE = 6;
const QUIET_ZONE = 4;

/** PNG data URL for an otpauth URI. The image is black on white so a camera can read it. */
export function mfaQrDataUrl(otpauthUri: string): string {
  if (!otpauthUri.startsWith('otpauth://')) throw new Error('MFA setup URI is not an otpauth link.');
  const code = qrcode(0, 'M');
  code.addData(otpauthUri);
  code.make();
  const count = code.getModuleCount();
  return pngDataUrl((row, col) => code.isDark(row, col), count);
}

function pngDataUrl(isDark: (row: number, col: number) => boolean, count: number): string {
  const size = (count + QUIET_ZONE * 2) * SCALE;
  const stride = size + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y += 1) {
    const filterAt = y * stride;
    raw[filterAt] = 0;
    const moduleY = Math.floor(y / SCALE) - QUIET_ZONE;
    for (let x = 0; x < size; x += 1) {
      const moduleX = Math.floor(x / SCALE) - QUIET_ZONE;
      const on = moduleX >= 0 && moduleY >= 0 && moduleX < count && moduleY < count && isDark(moduleY, moduleX);
      raw[filterAt + 1 + x] = on ? 0x00 : 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      const mask = (crc & 1) === 1 ? 0xedb88320 : 0;
      crc = (crc >>> 1) ^ mask;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
