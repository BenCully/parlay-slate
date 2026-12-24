const MAX_BYTES = 96 * 1024;
const MAX_EDGE = 256;
const DECODE_MS = 10_000;

export async function prepareAvatar(file: File, decodeMs = DECODE_MS): Promise<Blob> {
  if (file.type !== 'image/jpeg' && file.type !== 'image/png' && file.type !== 'image/webp') {
    throw new Error('Use a JPEG, PNG, or WebP image.');
  }
  const resized = await resize(file, decodeMs).catch(() => null);
  if (resized && resized.size > 0 && resized.size <= MAX_BYTES) return resized;
  // A small PNG is stored only after the server strips text chunks. JPEG and
  // WebP have to be re-encoded here so a failed decode cannot upload the original.
  if (file.type === 'image/png' && file.size > 0 && file.size <= MAX_BYTES) return file;
  if (file.type === 'image/png' || (resized && resized.size > MAX_BYTES)) {
    throw new Error('That image is too large.');
  }
  throw new Error('Could not read that image.');
}

async function resize(file: File, decodeMs: number): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = await load(url, decodeMs);
    const longest = Math.max(image.width, image.height);
    if (!longest) return null;
    const scale = Math.min(1, MAX_EDGE / longest);
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function load(url: string, decodeMs: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      if (!ok) image.src = '';
      if (ok) resolve(image);
      else reject(new Error('Could not read that image.'));
    };
    const timer = setTimeout(() => finish(false), decodeMs);
    image.onload = () => finish(true);
    image.onerror = () => finish(false);
    image.src = url;
  });
}
