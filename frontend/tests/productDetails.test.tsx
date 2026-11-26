import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';
import { ApiError } from '../src/api/client';
import { checkFiles } from '../src/components/products/ImagePicker';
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
    expect(main).toHaveAttribute('src', '/uploads/1.png');
    expect(screen.getByText('Primary')).toBeInTheDocument();
  });

  it('switches the main image when a thumbnail is clicked', async () => {
    const user = userEvent.setup();
    mocked.product.mockResolvedValue(withImages(3));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Show image 3' }));
    expect(screen.getAllByRole('img', { name: 'Wireless Mouse' })[0]).toHaveAttribute('src', '/uploads/3.png');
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
