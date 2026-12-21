import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { inflateSync } from 'node:zlib';
import jsQrModule from 'jsqr';
import { mfaQrDataUrl } from '../../server/mfa-qr.js';

type QrDecoder = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;

const jsQR: QrDecoder = typeof jsQrModule === 'function' ? jsQrModule : (jsQrModule.default as QrDecoder);

const URI = 'otpauth://totp/Parlay%20Slate:setup%40example.com?secret=SECRET123&issuer=Parlay%20Slate';

describe('mfa QR', () => {
  test('the PNG scans back to the otpauth URI', () => {
    const url = mfaQrDataUrl(URI);
    const image = decodePng(url);
    const code = jsQR(image.pixels, image.width, image.height);
    assert.equal(code?.data, URI);
  });

  test('rejects a value that is not an authenticator link', () => {
    assert.throws(() => mfaQrDataUrl('https://example.com/secret'), /otpauth/);
  });
});

function decodePng(dataUrl: string): { width: number; height: number; pixels: Uint8ClampedArray } {
  const prefix = 'data:image/png;base64,';
  assert.equal(dataUrl.startsWith(prefix), true);
  const png = Buffer.from(dataUrl.slice(prefix.length), 'base64');
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  let offset = 8;
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString('ascii');
    const data = png.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.equal(data[8], 8);
      assert.equal(data[9], 0);
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  const raw = inflateSync(Buffer.concat(idat));
  const pixels = new Uint8ClampedArray(width * height * 4);
  const stride = width + 1;
  assert.equal(raw.length, stride * height);
  for (let y = 0; y < height; y += 1) {
    assert.equal(raw[y * stride], 0);
    for (let x = 0; x < width; x += 1) {
      const gray = raw[y * stride + 1 + x] ?? 0;
      const at = (y * width + x) * 4;
      pixels[at] = gray;
      pixels[at + 1] = gray;
      pixels[at + 2] = gray;
      pixels[at + 3] = 255;
    }
  }
  return { width, height, pixels };
}
