import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';
import { ApiError } from '../src/api/client';
import { checkFiles } from '../src/components/products/ImagePicker';
import { assessDimensions, resized, srcSet } from '../src/utils/images';
import ProductDetails from '../src/pages/ProductDetails';
import { product, renderApp } from './fixtures';

vi.mock('../src/api', () => ({ api: { product: vi.fn(), uploadProductImages: vi.fn(), deleteProductImage: vi.fn(), setPrimaryImage: vi.fn(), updateProduct: vi.fn(), deleteProduct: vi.fn() } }));
const mocked = vi.mocked(api, true);

const img = (n: number) => ({ id: `img${n}`, url: `/uploads/${n}.png`, position: n - 1 });
const withImages = (n: number) => ({ ...product('PROD-A', 'Wireless Mouse', '799.00', 5), images: Array.from({ length: n }, (_, i) => img(i + 1)), imageUrl: n ? '/uploads/1.png' : null });
const file = (name: string, type = 'image/png', size = 100) => new File([new Uint8Array(size)], name, { type });

const renderPage = () => renderApp(<Routes><Route path="/products/:id" element={<ProductDetails />} /></Routes>, { route: '/products/id-PROD-A' });
beforeEach(() => vi.resetAllMocks());

describe('Product details page', () => {
  it('shows price, stock, description, SKU and a gallery with the primary image selected', async () => {
    mocked.product.mockResolvedValue(withImages(3));
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Wireless Mouse' })).toBeInTheDocument();
    expect(screen.getByTestId('product-price')).toHaveTextContent('₹799.00');
    expect(screen.getByTestId('product-stock')).toHaveTextContent('5');
    expect(screen.getByText('Wireless Mouse description')).toBeInTheDocument();
    expect(screen.getByText('Low stock')).toBeInTheDocument();
    const main = screen.getAllByRole('img', { name: 'Wireless Mouse' })[0]!;
    expect(main).toHaveAttribute('src', '/uploads/1.png?w=1280');
    expect(screen.getByText('Primary')).toBeInTheDocument();
  });

  it('switches the main image when a thumbnail is clicked', async () => {
    const user = userEvent.setup();
    mocked.product.mockResolvedValue(withImages(3));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Show image 3' }));
    expect(screen.getAllByRole('img', { name: 'Wireless Mouse' })[0]).toHaveAttribute('src', '/uploads/3.png?w=1280');
  });

  it('shows a placeholder when there are no images', async () => {
    mocked.product.mockResolvedValue(withImages(0));
    renderPage();
    expect(await screen.findByRole('img', { name: 'Wireless Mouse (no image)' })).toBeInTheDocument();
  });

  it('previews chosen files, removes one from the selection, then uploads the rest', async () => {
    const user = userEvent.setup();
    mocked.product.mockResolvedValue(withImages(1));
    mocked.uploadProductImages.mockResolvedValue(withImages(3));
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
    renderPage();
    const input = await screen.findByLabelText('Add images file input');
    await user.upload(input, [file('a.png'), file('b.jpg', 'image/jpeg'), file('c.webp', 'image/webp')]);
    expect(within(screen.getByLabelText('Selected images')).getAllByRole('img')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Remove b.jpg' }));
    await user.click(screen.getByRole('button', { name: 'Upload 2 images' }));
    await waitFor(() => expect(mocked.uploadProductImages).toHaveBeenCalled());
    const [id, files] = mocked.uploadProductImages.mock.calls[0]!;
    expect(id).toBe('id-PROD-A');
    expect((files as File[]).map((f) => f.name)).toEqual(['a.png', 'c.webp']);
  });

  it('rejects unsupported and oversize files before upload and explains why', async () => {
    const user = userEvent.setup({ applyAccept: false });
    mocked.product.mockResolvedValue(withImages(0));
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
    renderPage();
    await user.upload(await screen.findByLabelText('Add images file input'), [file('notes.pdf', 'application/pdf'), file('huge.png', 'image/png', 5 * 1024 * 1024 + 1), file('ok.png')]);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('"notes.pdf" is not a JPEG, PNG, WebP or GIF image');
    expect(alert).toHaveTextContent('"huge.png" is larger than 5 MB');
    expect(within(screen.getByLabelText('Selected images')).getAllByRole('img')).toHaveLength(1);
    expect(mocked.uploadProductImages).not.toHaveBeenCalled();
  });

  it('makes an image primary and deletes an image through the API', async () => {
    const user = userEvent.setup();
    mocked.product.mockResolvedValue(withImages(3));
    mocked.setPrimaryImage.mockResolvedValue(withImages(3));
    mocked.deleteProductImage.mockResolvedValue(withImages(2));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Make image 2 primary' }));
    await waitFor(() => expect(mocked.setPrimaryImage).toHaveBeenCalled());
    expect(mocked.setPrimaryImage.mock.calls[0]?.slice(0, 2)).toEqual(['id-PROD-A', 'img2']);
    await user.click(screen.getByRole('button', { name: 'Delete image 3' }));
    await waitFor(() => expect(mocked.deleteProductImage).toHaveBeenCalled());
    expect(mocked.deleteProductImage.mock.calls[0]?.slice(0, 2)).toEqual(['id-PROD-A', 'img3']);
  });

  it('hides the uploader at the 8-image limit', async () => {
    mocked.product.mockResolvedValue(withImages(8));
    renderPage();
    expect(await screen.findByText(/maximum of 8 images/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Add images file input')).not.toBeInTheDocument();
  });

  it('shows a not-found state', async () => {
    mocked.product.mockRejectedValue(new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found'));
    renderPage();
    expect(await screen.findByText('Product not found', { selector: 'p' })).toBeInTheDocument();
  });
});

describe('checkFiles', () => {
  it('caps at 5 per upload and at the remaining slots', () => {
    const files = Array.from({ length: 7 }, (_, i) => file(`${i}.png`));
    expect(checkFiles(files, 8).ok).toHaveLength(5);
    const limited = checkFiles(files.slice(0, 4), 2);
    expect(limited.ok).toHaveLength(2);
    expect(limited.problems[0]).toMatch(/Only 2 more images/);
  });
});

describe('image sizes per block', () => {
  it('main viewer, thumbnails and the page each request an appropriately sized variant', async () => {
    mocked.product.mockResolvedValue(withImages(2));
    renderPage();
    await screen.findByRole('heading', { name: 'Wireless Mouse' });
    const main = screen.getAllByRole('img', { name: 'Wireless Mouse' })[0]!;
    expect(main).toHaveAttribute('src', '/uploads/1.png?w=1280');
    expect(main).toHaveAttribute('srcset', '/uploads/1.png?w=640 640w, /uploads/1.png?w=1280 1280w');
    expect(main.className).toContain('aspect-[4/3]');
    expect(main.className).toContain('object-contain'); // whole product visible, never cropped
    const thumb = screen.getByAltText('Wireless Mouse thumbnail 2');
    expect(thumb).toHaveAttribute('src', '/uploads/2.png?w=160'); // not the full-size original
    expect(thumb).toHaveAttribute('sizes', '64px'); // tells the browser its real display width so it picks the small file
    expect(thumb.className).toContain('object-cover');
  });

  it('shows the recommended upload size', async () => {
    mocked.product.mockResolvedValue(withImages(0));
    renderPage();
    const guide = await screen.findByTestId('image-size-guide');
    expect(guide).toHaveTextContent('1200 × 900 px');
    expect(guide).toHaveTextContent('4:3');
    expect(guide).toHaveTextContent('at least 600 × 450 px');
  });

  describe('dimension advice for chosen files', () => {
    // Fake decoder: a file named "…-WxH.png" reports that size.
    beforeEach(() => {
      URL.createObjectURL = vi.fn((f: Blob) => `blob:${(f as File).name}`);
      URL.revokeObjectURL = vi.fn();
      vi.stubGlobal('Image', class {
        naturalWidth = 0; naturalHeight = 0; onload: (() => void) | null = null;
        set src(v: string) { const m = v.match(/-(\d+)x(\d+)\./); this.naturalWidth = Number(m?.[1]); this.naturalHeight = Number(m?.[2]); queueMicrotask(() => this.onload?.()); }
      });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('warns (without blocking) about small and badly shaped images, and stays quiet for a good one', async () => {
      const user = userEvent.setup();
      mocked.product.mockResolvedValue(withImages(0));
      renderPage();
      await user.upload(await screen.findByLabelText('Add images file input'), [file('tiny-300x200.png'), file('banner-3000x600.png'), file('good-1200x900.png')]);
      const list = await screen.findByLabelText('Image size advice');
      expect(list).toHaveTextContent('“tiny-300x200.png” is small (300 × 200px)');
      expect(list).toHaveTextContent('“banner-3000x600.png” has a wide shape');
      expect(list).not.toHaveTextContent('good-1200x900.png');
      // all three are still selected and can be uploaded
      expect(within(screen.getByLabelText('Selected images')).getAllByRole('img')).toHaveLength(3);
      expect(screen.getByRole('button', { name: 'Upload 3 images' })).toBeEnabled();
    });
  });
});

describe('image helpers', () => {
  it('builds resized URLs and srcsets', () => {
    expect(resized('/uploads/a.jpg', 320)).toBe('/uploads/a.jpg?w=320');
    expect(srcSet('/uploads/a.jpg', [160, 320])).toBe('/uploads/a.jpg?w=160 160w, /uploads/a.jpg?w=320 320w');
  });

  it.each([
    [1200, 900, 0], [1600, 1200, 0], [1000, 800, 0], [800, 600, 0],      // good: 4:3-ish and big enough
    [599, 450, 1], [300, 200, 1],                                          // too small
    [3000, 600, 1], [600, 1800, 1],                                        // wrong shape
    [200, 900, 2],                                                         // too small AND wrong shape
  ])('assessDimensions(%i × %i) gives %i piece(s) of advice', (w, h, count) => {
    expect(assessDimensions(w, h)).toHaveLength(count);
  });
});
