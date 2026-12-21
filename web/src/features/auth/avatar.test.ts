import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareAvatar } from './avatar';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('prepareAvatar', () => {
  it('rejects a file that is not a JPEG, PNG, or WebP', async () => {
    const file = new File([new Uint8Array([1])], 'a.gif', { type: 'image/gif' });
    await expect(prepareAvatar(file)).rejects.toThrow('Use a JPEG, PNG, or WebP image.');
  });

  it('paints white behind the image and returns the resized JPEG', async () => {
    const order: string[] = [];
    let fillStyle = '';
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:avatar');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    class ReadyImage {
      width = 400;
      height = 200;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        this.onload?.();
      }
    }
    vi.stubGlobal('Image', ReadyImage);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          set fillStyle(value: string) {
            fillStyle = value;
          },
          get fillStyle() {
            return fillStyle;
          },
          fillRect: () => order.push(`fill:${fillStyle}`),
          drawImage: () => order.push('draw'),
        }) as unknown as CanvasRenderingContext2D,
    );
    const jpeg = new Blob([new Uint8Array(32)], { type: 'image/jpeg' });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(jpeg);
    });

    const file = new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' });
    const saved = await prepareAvatar(file, 1000);
    expect(saved).toBe(jpeg);
    expect(order).toEqual(['fill:#ffffff', 'draw']);
  });

  it('does not upload the original JPEG when decoding times out', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:avatar');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    class SilentImage {
      static last: SilentImage | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      src = 'pending';
      constructor() {
        SilentImage.last = this;
      }
    }
    vi.stubGlobal('Image', SilentImage);
    const file = new File([new Uint8Array([1, 2, 3])], 'shot.jpg', { type: 'image/jpeg' });
    await expect(prepareAvatar(file, 20)).rejects.toThrow('Could not read that image.');
    expect(SilentImage.last?.onload).toBeNull();
    expect(SilentImage.last?.onerror).toBeNull();
    expect(SilentImage.last?.src).toBe('');
  });

  it('keeps a small PNG when the picture cannot be decoded', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:avatar');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    class SilentImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      src = '';
    }
    vi.stubGlobal('Image', SilentImage);
    const file = new File([new Uint8Array([1, 2, 3])], 'mark.png', { type: 'image/png' });
    await expect(prepareAvatar(file, 20)).resolves.toBe(file);
  });

  it('says a PNG over 96 KB is too large when it cannot be resized', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:avatar');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    class SilentImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      src = '';
    }
    vi.stubGlobal('Image', SilentImage);
    const file = new File([new Uint8Array(100_000)], 'big.png', { type: 'image/png' });
    await expect(prepareAvatar(file, 20)).rejects.toThrow('That image is too large.');
  });
});
