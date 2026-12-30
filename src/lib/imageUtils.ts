/**
 * Compresses an uploaded image file to WebP on the client before uploading to Firebase Storage.
 * Keeps studio quality crisp (max 1400px, quality 0.84) while cutting file sizes 5-10x.
 */
export async function compressImageToWebp(
  file: File,
  maxDimension = 1400,
  quality = 0.84
): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  // Already tiny WebP — skip re-encoding
  if (file.type === 'image/webp' && file.size < 180 * 1024) return file;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      image.src = url;
    });

    let { width, height } = img;
    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', quality)
    );
    if (!blob || blob.size >= file.size) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || `photo_${Date.now()}`;
    return new File([blob], `${baseName}.webp`, { type: 'image/webp' });
  } catch {
    return file;
  }
}
