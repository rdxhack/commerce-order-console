import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { RequestHandler } from 'express';
import sharp from 'sharp';
import { AppError } from '../utils/errors.js';
import { uploadDir, variantCacheDir, VARIANT_WIDTHS } from '../utils/images.js';

// Stored names are always <uuid>.<ext>; anything else (path tricks included) never reaches the file system.
const STORED_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/;

/**
 * GET /uploads/<file>?w=<160|320|640|1280>  ->  the image resized to that width (never enlarged),
 * as WebP, with EXIF/GPS metadata removed and EXIF rotation applied. Results are cached on disk, so each
 * size is generated once. Without `w` (or for animated GIFs) the original file is served by express.static.
 * Works for images uploaded before this feature existed, since variants are derived on demand.
 */
export const imageVariantHandler: RequestHandler = async (req, res, next) => {
  if (req.query.w === undefined) return next();
  try {
    const file = String(req.params.file);
    const width = Number(req.query.w);
    if (!STORED_NAME.test(file)) throw new AppError(404, 'NOT_FOUND', 'File not found');
    if (!(VARIANT_WIDTHS as readonly number[]).includes(width)) {
      throw new AppError(400, 'VALIDATION_ERROR', `w must be one of ${VARIANT_WIDTHS.join(', ')}`);
    }
    const source = path.join(uploadDir(), file);
    if (!existsSync(source)) throw new AppError(404, 'NOT_FOUND', 'File not found');
    if (file.endsWith('.gif')) return next(); // keep animation: serve the original

    const cached = path.join(variantCacheDir(), `${file.replace(/\.[^.]+$/, '')}-${width}.webp`);
    if (!existsSync(cached)) {
      try {
        const buffer = await sharp(source).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
        await mkdir(variantCacheDir(), { recursive: true });
        const tmp = `${cached}.${randomUUID()}.tmp`;
        await writeFile(tmp, buffer);
        await rename(tmp, cached); // atomic: concurrent requests never see a half-written file
      } catch (error) {
        console.error('[image-variant] resize failed, serving original', file, error);
        return next(); // e.g. a corrupt image: fall back to the original rather than failing the page
      }
    }
    res.sendFile(cached, { dotfiles: 'allow', immutable: true, maxAge: '1y', headers: { 'X-Content-Type-Options': 'nosniff' } }, (err) => { if (err) next(err); });
  } catch (error) {
    next(error);
  }
};
