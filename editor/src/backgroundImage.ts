/** The game's 16:9 stage, in pixels. */
const WIDTH = 1600;
const HEIGHT = 900;
/** Longest a stored background may be, as a data URL: it is part of the world's file. */
const MAX_LENGTH = 1200000;

/**
 * An uploaded picture as a world stores it: cropped to fill the stage, its see-through parts filled in, as a JPEG
 * data URL small enough to keep saves portable. Throws, in words for the user, when the file won't do.
 */
export async function fitBackground(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
    throw new Error('Choose a PNG, JPEG or WebP under 10 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width > 8192 || bitmap.height > 8192 || bitmap.width * bitmap.height > 32000000)
      throw new Error('Choose an image no larger than 8192 pixels per side and 32 megapixels.');
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing is unavailable in this browser.');
    context.fillStyle = '#10151e';
    context.fillRect(0, 0, WIDTH, HEIGHT);
    const scale = Math.max(WIDTH / bitmap.width, HEIGHT / bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    context.drawImage(bitmap, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height);
    for (const quality of [0.85, 0.65]) {
      const image = canvas.toDataURL('image/jpeg', quality);
      if (image.length <= MAX_LENGTH) return image;
    }
    throw new Error('This image is too detailed to store. Try a smaller or simpler image.');
  } finally {
    bitmap.close();
  }
}
