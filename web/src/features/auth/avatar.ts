const MAX_BYTES = 96 * 1024;
const MAX_EDGE = 256;

export async function prepareAvatar(file: File): Promise<Blob> {
  if (file.type !== 'image/jpeg' && file.type !== 'image/png' && file.type !== 'image/webp') {
    throw new Error('Use a JPEG, PNG, or WebP image.');
  }
  const resized = await resize(file).catch(() => null);
  if (resized && resized.size > 0 && resized.size <= MAX_BYTES) return resized;
  if (file.size > 0 && file.size <= MAX_BYTES) return file;
  throw new Error('That image is too large.');
}

async function resize(file: File): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = await load(url);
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
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => reject(new Error('Could not read that image.')), 250);
    image.onload = () => {
      clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Could not read that image.'));
    };
    image.src = url;
  });
}
