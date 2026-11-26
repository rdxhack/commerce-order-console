import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES_PER_UPLOAD = 5;
export const MAX_IMAGES_PER_PRODUCT = 8;
/** Widths (px) the server will resize to on request: thumbnails, cards, large views. A fixed whitelist stops anyone forcing unbounded work. */
export const VARIANT_WIDTHS = [160, 320, 640, 1280] as const;
export const variantCacheDir = () => path.join(uploadDir(), '.cache');

export const uploadDir = () => path.resolve(process.env.UPLOAD_DIR ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '../../uploads'));
export const imageUrl = (filename: string) => `/uploads/${filename}`;

/** Detects the real image type from magic bytes; never trusts the client-supplied MIME type or filename. SVG is deliberately unsupported (script injection risk). */
export function detectImageType(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length >= 6 && ['GIF87a', 'GIF89a'].includes(buf.subarray(0, 6).toString('latin1'))) return { ext: 'gif', mime: 'image/gif' };
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

export async function saveImageFile(buf: Buffer, ext: string) {
  await mkdir(uploadDir(), { recursive: true });
  const filename = `${randomUUID()}.${ext}`;
  await writeFile(path.join(uploadDir(), filename), buf, { flag: 'wx' });
  return filename;
}

/** Best-effort removal of the original and every cached resized variant; a missing file is not an error. */
export async function removeImageFiles(filenames: string[]) {
  const targets = filenames.flatMap((f) => {
    const name = path.basename(f);
    const base = name.replace(/\.[^.]+$/, '');
    return [path.join(uploadDir(), name), ...VARIANT_WIDTHS.map((w) => path.join(variantCacheDir(), `${base}-${w}.webp`))];
  });
  await Promise.all(targets.map((t) => unlink(t).catch(() => undefined)));
}
