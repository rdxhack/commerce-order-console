import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { uploadDir } from '../src/utils/images.js';
import { api, placeOrder, productBySku, resetDb } from './helpers.js';

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// Minimal but valid headers; detection is by magic bytes.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(32)]);
const GIF = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32)]);

const upload = (id: string, files: Array<[Buffer, string]>) => {
  let r = api().post(`/api/products/${id}/images`);
  for (const [buf, name] of files) r = r.attach('images', buf, name);
  return r;
};
const fileOf = (url: string) => path.join(uploadDir(), path.basename(url));
const idOf = async (sku: string) => (await productBySku(sku)).id;

describe('product images', () => {
  it('uploads multiple images (201), keeps order, exposes urls and a primary imageUrl', async () => {
    const id = await idOf('PROD-A');
    const res = await upload(id, [[PNG, 'front.png'], [JPG, 'side.jpg'], [WEBP, 'back.webp'], [GIF, 'anim.gif']]);
    expect(res.status).toBe(201);
    const { images, imageUrl } = res.body.data;
    expect(images).toHaveLength(4);
    expect(images.map((i: any) => i.position)).toEqual([0, 1, 2, 3]);
    expect(imageUrl).toBe(images[0].url);
    expect(images.map((i: any) => i.url.split('.').pop())).toEqual(['png', 'jpg', 'webp', 'gif']);
    for (const i of images) expect(existsSync(fileOf(i.url))).toBe(true);
  });

  it('serves uploaded files with nosniff, the right type and 404 JSON for unknown files', async () => {
    const id = await idOf('PROD-A');
    const { images } = (await upload(id, [[PNG, 'a.png']])).body.data;
    const file = await api().get(images[0].url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    const missing = await api().get(`/uploads/${randomUUID()}.png`);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  it('includes images in list and detail endpoints; products without images get imageUrl null', async () => {
    const id = await idOf('PROD-A');
    await upload(id, [[PNG, 'a.png']]);
    const list = (await api().get('/api/products')).body.data;
    expect(list.find((p: any) => p.sku === 'PROD-A').images).toHaveLength(1);
    expect(list.find((p: any) => p.sku === 'PROD-C')).toMatchObject({ images: [], imageUrl: null });
    expect((await api().get(`/api/products/${id}`)).body.data.images).toHaveLength(1);
  });

  it('appends to existing images on later uploads', async () => {
    const id = await idOf('PROD-A');
    await upload(id, [[PNG, 'a.png']]);
    const res = await upload(id, [[JPG, 'b.jpg']]);
    expect(res.body.data.images.map((i: any) => i.position)).toEqual([0, 1]);
  });

  it('rejects non-images and spoofed files; nothing is stored (all-or-nothing)', async () => {
    const id = await idOf('PROD-A');
    const text = await upload(id, [[PNG, 'ok.png'], [Buffer.from('hello world, not an image'), 'evil.png']]);
    expect(text.status).toBe(400);
    expect(text.body.error.code).toBe('INVALID_IMAGE');
    expect(text.body.error.message).toContain('evil.png');
    const svg = await upload(id, [[Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'x.svg']]);
    expect(svg.status).toBe(400);
    expect(await prisma.productImage.count()).toBe(0);
  });

  it('rejects empty uploads, oversize files and too many files per request', async () => {
    const id = await idOf('PROD-A');
    expect((await api().post(`/api/products/${id}/images`)).status).toBe(400);
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024 + 10)]);
    const tooBig = await upload(id, [[big, 'big.png']]);
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.error.message).toContain('5 MB');
    const many = await upload(id, Array.from({ length: 6 }, (_, i) => [PNG, `${i}.png`] as [Buffer, string]));
    expect(many.status).toBe(400);
    expect(await prisma.productImage.count()).toBe(0);
  });

  it('enforces the 8-image limit per product (409) and leaves no stray files', async () => {
    const id = await idOf('PROD-A');
    await upload(id, Array.from({ length: 5 }, (_, i) => [PNG, `${i}.png`] as [Buffer, string]));
    await upload(id, Array.from({ length: 3 }, (_, i) => [JPG, `${i}.jpg`] as [Buffer, string]));
    const before = (await prisma.productImage.findMany()).map((i) => i.filename);
    const res = await upload(id, [[PNG, 'ninth.png']]);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IMAGE_LIMIT_EXCEEDED');
    expect(await prisma.productImage.count()).toBe(8);
    expect(before.every((f) => existsSync(path.join(uploadDir(), f)))).toBe(true);
  });

  it('concurrent uploads cannot exceed the limit', async () => {
    const id = await idOf('PROD-A');
    await upload(id, Array.from({ length: 5 }, (_, i) => [PNG, `${i}.png`] as [Buffer, string]));
    const results = await Promise.all([1, 2, 3].map((n) => upload(id, [[JPG, `${n}a.jpg`], [JPG, `${n}b.jpg`]])));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1); // 5 + 2 = 7; a second batch would make 9
    expect(await prisma.productImage.count()).toBe(7);
  });

  it('404s for unknown or archived products', async () => {
    expect((await upload(randomUUID(), [[PNG, 'a.png']])).status).toBe(404);
    expect((await api().post('/api/products/bad/images')).status).toBe(400);
  });

  it('sets a primary image by moving it to the front', async () => {
    const id = await idOf('PROD-A');
    const { images } = (await upload(id, [[PNG, 'a.png'], [JPG, 'b.jpg'], [GIF, 'c.gif']])).body.data;
    const res = await api().post(`/api/products/${id}/images/${images[2].id}/primary`);
    expect(res.status).toBe(200);
    expect(res.body.data.images.map((i: any) => i.id)).toEqual([images[2].id, images[0].id, images[1].id]);
    expect(res.body.data.images.map((i: any) => i.position)).toEqual([0, 1, 2]);
    expect(res.body.data.imageUrl).toBe(images[2].url);
    expect((await api().post(`/api/products/${id}/images/${randomUUID()}/primary`)).status).toBe(404);
  });

  it('deletes one image (row + file) and keeps the others', async () => {
    const id = await idOf('PROD-A');
    const { images } = (await upload(id, [[PNG, 'a.png'], [JPG, 'b.jpg']])).body.data;
    const res = await api().delete(`/api/products/${id}/images/${images[0].id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.images).toHaveLength(1);
    expect(existsSync(fileOf(images[0].url))).toBe(false);
    expect(existsSync(fileOf(images[1].url))).toBe(true);
    expect((await api().delete(`/api/products/${id}/images/${images[0].id}`)).status).toBe(404);
  });

  it('cannot delete an image through a different product', async () => {
    const a = await idOf('PROD-A');
    const c = await idOf('PROD-C');
    const { images } = (await upload(a, [[PNG, 'a.png']])).body.data;
    expect((await api().delete(`/api/products/${c}/images/${images[0].id}`)).status).toBe(404);
    expect(await prisma.productImage.count()).toBe(1);
  });

  it('hard-deleting a never-ordered product removes its image rows and files', async () => {
    const created = (await api().post('/api/products').send({ sku: 'IMG-1', name: 'Imaged', price: '10', stockQuantity: 1 })).body.data;
    const { images } = (await upload(created.id, [[PNG, 'a.png'], [JPG, 'b.jpg']])).body.data;
    expect((await api().delete(`/api/products/${created.id}`)).body.data.result).toBe('DELETED');
    expect(await prisma.productImage.count()).toBe(0);
    for (const i of images) expect(existsSync(fileOf(i.url))).toBe(false);
  });

  it('archiving an ordered product keeps its image files', async () => {
    const id = await idOf('PROD-A');
    const { images } = (await upload(id, [[PNG, 'a.png']])).body.data;
    await placeOrder([{ sku: 'PROD-A', quantity: 1 }]);
    expect((await api().delete(`/api/products/${id}`)).body.data.result).toBe('ARCHIVED');
    expect(existsSync(fileOf(images[0].url))).toBe(true);
    expect((await upload(id, [[JPG, 'b.jpg']])).status).toBe(404); // archived products are read-only
  });
});
