import { PROFILE_PHOTO_JPEG_QUALITY, PROFILE_PHOTO_MAX_SIDE } from '@jeeker/shared';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export async function compressPhoto(
  uri: string, maxSide = PROFILE_PHOTO_MAX_SIDE, quality = PROFILE_PHOTO_JPEG_QUALITY,
) {
  const context = ImageManipulator.manipulate(uri);
  try {
    let image = await context.renderAsync().catch(() => null);
    if (!image) return null;
    try {
      const scale = maxSide / Math.max(image.width, image.height);
      if (scale < 1) {
        context.resize({
          width: Math.max(1, Math.round(image.width * scale)),
          height: Math.max(1, Math.round(image.height * scale)),
        });
        const resized = await context.renderAsync();
        image.release();
        image = resized;
      }
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: quality });
      return new File(saved.uri);
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}
