import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../db.js';
import { AppError } from '../utils/errors.js';
import { detectImageType, MAX_IMAGES_PER_PRODUCT, removeImageFiles, saveImageFile } from '../utils/images.js';
import { toProductDto } from '../utils/serializers.js';
import type { createProductSchema, updateProductSchema } from '../validators/schemas.js';

type CreateInput = z.infer<typeof createProductSchema>;
type UpdateInput = z.infer<typeof updateProductSchema>;

const withImages = { images: { orderBy: { position: 'asc' as const } } };
const skuConflict = (sku?: string) => new AppError(409, 'SKU_ALREADY_EXISTS', sku ? `A product with SKU ${sku} already exists` : 'A product with this SKU already exists', sku ? { sku } : undefined);
const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export async function listProducts(query: { search?: string; page: number; limit: number }) {
  const where: Prisma.ProductWhereInput = {
    archivedAt: null,
    ...(query.search ? { OR: [{ name: { contains: query.search, mode: 'insensitive' } }, { sku: { contains: query.search, mode: 'insensitive' } }] } : {}),
  };
  const [total, products] = await prisma.$transaction([
    prisma.product.count({ where }),
    // sku is unique, so the order is total and pages never overlap or skip rows
    prisma.product.findMany({ where, include: withImages, orderBy: { sku: 'asc' }, skip: (query.page - 1) * query.limit, take: query.limit }),
  ]);
  return {
    products: products.map(toProductDto),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
  };
}

export async function getProduct(id: string) {
  const product = await prisma.product.findFirst({ where: { id, archivedAt: null }, include: withImages });
  if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  return toProductDto(product);
}

export async function createProduct(input: CreateInput) {
  try {
    return toProductDto(await prisma.product.create({ data: input, include: withImages }));
  } catch (e) {
    if (isUniqueViolation(e)) throw skuConflict(input.sku);
    throw e;
  }
}

/**
 * Updates catalogue data. Price changes never touch existing orders (they hold price snapshots).
 * `stockQuantity` is an absolute set (manual stock adjustment); the row lock taken by the UPDATE
 * serialises it against in-flight order transactions.
 */
export async function updateProduct(id: string, input: UpdateInput) {
  try {
    const result = await prisma.product.updateMany({ where: { id, archivedAt: null }, data: input });
    if (result.count === 0) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  } catch (e) {
    if (isUniqueViolation(e)) throw skuConflict(input.sku);
    throw e;
  }
  return getProduct(id);
}

/**
 * Never-ordered products are deleted outright (freeing the SKU, removing their images).
 * Products that appear in order history are archived instead, so historical orders and
 * stock restoration on cancellation stay valid.
 */
export async function deleteProduct(id: string) {
  let filenames: string[] = [];
  const outcome = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM products WHERE id = ${id}::uuid AND archived_at IS NULL FOR UPDATE`;
    if (rows.length === 0) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    const used = await tx.orderItem.count({ where: { productId: id } });
    if (used === 0) {
      filenames = (await tx.productImage.findMany({ where: { productId: id }, select: { filename: true } })).map((i) => i.filename);
      await tx.product.delete({ where: { id } }); // image rows cascade
      return { id, result: 'DELETED' as const };
    }
    await tx.product.update({ where: { id }, data: { archivedAt: new Date() } });
    return { id, result: 'ARCHIVED' as const };
  });
  await removeImageFiles(filenames);
  return outcome;
}

export interface UploadedFile { buffer: Buffer; originalname: string }

/**
 * Adds images to a product. Files are validated by magic bytes first; nothing is written
 * unless every file is a valid image. The product row is locked while positions are
 * assigned and the per-product limit is checked, so concurrent uploads cannot exceed it.
 */
export async function addProductImages(id: string, files: UploadedFile[]) {
  if (files.length === 0) throw new AppError(400, 'INVALID_IMAGE', 'Choose at least one image to upload');
  const detected = files.map((f) => {
    const type = detectImageType(f.buffer);
    if (!type) throw new AppError(400, 'INVALID_IMAGE', `"${f.originalname}" is not a supported image (use JPEG, PNG, WebP or GIF)`, { file: f.originalname });
    return { file: f, type };
  });

  const saved: string[] = [];
  try {
    await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM products WHERE id = ${id}::uuid AND archived_at IS NULL FOR UPDATE`;
      if (rows.length === 0) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      const count = await tx.productImage.count({ where: { productId: id } });
      const maxPos = (await tx.productImage.aggregate({ where: { productId: id }, _max: { position: true } }))._max.position ?? -1;
      if (count + detected.length > MAX_IMAGES_PER_PRODUCT) {
        throw new AppError(409, 'IMAGE_LIMIT_EXCEEDED', `A product can have at most ${MAX_IMAGES_PER_PRODUCT} images (it has ${count})`, { current: count, max: MAX_IMAGES_PER_PRODUCT });
      }
      let position = maxPos + 1;
      for (const { file, type } of detected) {
        const filename = await saveImageFile(file.buffer, type.ext);
        saved.push(filename);
        await tx.productImage.create({
          data: { productId: id, filename, originalName: file.originalname.slice(0, 200), mimeType: type.mime, sizeBytes: file.buffer.length, position: position++ },
        });
      }
    });
  } catch (e) {
    await removeImageFiles(saved); // roll back files written before a failure
    throw e;
  }
  return getProduct(id);
}

export async function deleteProductImage(productId: string, imageId: string) {
  const image = await prisma.productImage.findFirst({ where: { id: imageId, productId, product: { archivedAt: null } } });
  if (!image) throw new AppError(404, 'IMAGE_NOT_FOUND', 'Image not found');
  await prisma.productImage.delete({ where: { id: imageId } });
  await removeImageFiles([image.filename]);
  return getProduct(productId);
}

/** Moves an image to the front (position 0 = primary) and renumbers the rest. */
export async function setPrimaryImage(productId: string, imageId: string) {
  await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM products WHERE id = ${productId}::uuid AND archived_at IS NULL FOR UPDATE`;
    if (rows.length === 0) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    const images = await tx.productImage.findMany({ where: { productId }, orderBy: { position: 'asc' } });
    const target = images.find((i) => i.id === imageId);
    if (!target) throw new AppError(404, 'IMAGE_NOT_FOUND', 'Image not found');
    const ordered = [target, ...images.filter((i) => i.id !== imageId)];
    for (const [position, image] of ordered.entries()) {
      if (image.position !== position) await tx.productImage.update({ where: { id: image.id }, data: { position } });
    }
  });
  return getProduct(productId);
}
