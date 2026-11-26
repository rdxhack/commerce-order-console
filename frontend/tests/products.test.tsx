import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';
import { ApiError } from '../src/api/client';
import Products from '../src/pages/Products';
import { PRODUCTS, productPage, renderApp } from './fixtures';

vi.mock('../src/api', () => ({ api: { products: vi.fn(), createProduct: vi.fn(), updateProduct: vi.fn(), deleteProduct: vi.fn(), uploadProductImages: vi.fn(), deleteProductImage: vi.fn(), setPrimaryImage: vi.fn() } }));
const mocked = vi.mocked(api, true);

beforeEach(() => {
  vi.resetAllMocks();
  mocked.products.mockResolvedValue(productPage(PRODUCTS));
});

it('renders the product catalogue with SKU, price, stock and stock status', async () => {
  renderApp(<Products />);
  expect(await screen.findByText('USB-C Charging Cable')).toBeInTheDocument();
  expect(screen.getByText('PROD-C')).toBeInTheDocument();
  expect(screen.getByText('₹2,499.00')).toBeInTheDocument();
  expect(screen.getByText('In stock')).toBeInTheDocument();
  expect(screen.getByText('Low stock')).toBeInTheDocument();
  expect(screen.getByText('Out of stock')).toBeInTheDocument();
  expect(screen.getByText('20 available')).toBeInTheDocument();
});

describe('product management', () => {
  it('shows validation messages and does not call the API for invalid input', async () => {
    const user = userEvent.setup();
    renderApp(<Products />);
    await screen.findByText('Wireless Mouse');
    await user.click(screen.getByRole('button', { name: /Add Product/ }));
    await user.type(screen.getByLabelText('Price (INR)'), '1.999');
    await user.clear(screen.getByLabelText('Stock quantity'));
    await user.type(screen.getByLabelText('Stock quantity'), '-3');
    await user.click(screen.getByRole('button', { name: 'Add product' }));
    expect(await screen.findByText('SKU is required')).toBeInTheDocument();
    expect(screen.getByText('Name is required')).toBeInTheDocument();
    expect(screen.getByText(/at most 2 decimals/)).toBeInTheDocument();
    expect(screen.getByText(/whole number/)).toBeInTheDocument();
    expect(mocked.createProduct).not.toHaveBeenCalled();
  });

  it('creates a product and closes the dialog on success', async () => {
    const user = userEvent.setup();
    mocked.createProduct.mockResolvedValue({ ...PRODUCTS[0]!, sku: 'PROD-X', name: 'Webcam' });
    renderApp(<Products />);
    await screen.findByText('Wireless Mouse');
    await user.click(screen.getByRole('button', { name: /Add Product/ }));
    await user.type(screen.getByLabelText('SKU'), 'PROD-X');
    await user.type(screen.getByLabelText('Name'), 'Webcam');
    await user.type(screen.getByLabelText('Price (INR)'), '2999.50');
    await user.clear(screen.getByLabelText('Stock quantity'));
    await user.type(screen.getByLabelText('Stock quantity'), '7');
    await user.click(screen.getByRole('button', { name: 'Add product' }));
    await waitFor(() => expect(mocked.createProduct).toHaveBeenCalled());
    expect(mocked.createProduct.mock.calls[0]?.[0]).toEqual({ sku: 'PROD-X', name: 'Webcam', description: '', price: '2999.50', stockQuantity: 7 });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Product PROD-X added')).toBeInTheDocument();
  });

  it('shows a duplicate-SKU error from the server on the SKU field and keeps the dialog open', async () => {
    const user = userEvent.setup();
    mocked.createProduct.mockRejectedValue(new ApiError(409, 'SKU_ALREADY_EXISTS', 'A product with SKU PROD-A already exists'));
    renderApp(<Products />);
    await screen.findByText('Wireless Mouse');
    await user.click(screen.getByRole('button', { name: /Add Product/ }));
    await user.type(screen.getByLabelText('SKU'), 'PROD-A');
    await user.type(screen.getByLabelText('Name'), 'Dup');
    await user.type(screen.getByLabelText('Price (INR)'), '10');
    await user.click(screen.getByRole('button', { name: 'Add product' }));
    expect(await screen.findByText('A product with SKU PROD-A already exists')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('edits a product with its current values prefilled', async () => {
    const user = userEvent.setup();
    mocked.updateProduct.mockResolvedValue(PRODUCTS[0]!);
    renderApp(<Products />);
    await user.click(await screen.findByRole('button', { name: 'Edit Wireless Mouse' }));
    expect(screen.getByLabelText('SKU')).toHaveValue('PROD-A');
    expect(screen.getByLabelText('Stock quantity')).toHaveValue('5');
    await user.clear(screen.getByLabelText('Price (INR)'));
    await user.type(screen.getByLabelText('Price (INR)'), '899');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(mocked.updateProduct).toHaveBeenCalled());
    expect(mocked.updateProduct.mock.calls[0]?.slice(0, 2)).toEqual(['id-PROD-A', expect.objectContaining({ price: '899', stockQuantity: 5 })]);
  });

  it('requires confirmation before deleting, then calls the API', async () => {
    const user = userEvent.setup();
    mocked.deleteProduct.mockResolvedValue({ id: 'id-PROD-C', result: 'ARCHIVED' });
    renderApp(<Products />);
    await user.click(await screen.findByRole('button', { name: 'Delete USB-C Charging Cable' }));
    expect(mocked.deleteProduct).not.toHaveBeenCalled();
    expect(within(screen.getByRole('alertdialog')).getByText(/archived/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Yes, delete product' }));
    await waitFor(() => expect(mocked.deleteProduct).toHaveBeenCalled());
    expect(mocked.deleteProduct.mock.calls[0]?.[0]).toBe('id-PROD-C');
    expect(await screen.findByText(/archived \(kept in order history\)/)).toBeInTheDocument();
  });

  describe('images in the add/edit form', () => {
    const imgs = [1, 2, 3].map((n) => ({ id: `img${n}`, url: `/uploads/${n}.png`, position: n - 1 }));
    const withImages = { ...PRODUCTS[0]!, images: imgs, imageUrl: '/uploads/1.png' };
    const png = (name: string) => new File([new Uint8Array(10)], name, { type: 'image/png' });
    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => 'blob:x');
      URL.revokeObjectURL = vi.fn();
      mocked.products.mockResolvedValue(productPage([withImages, PRODUCTS[1]!]));
      mocked.updateProduct.mockResolvedValue(withImages);
      mocked.uploadProductImages.mockResolvedValue(withImages);
      mocked.deleteProductImage.mockResolvedValue(withImages);
      mocked.setPrimaryImage.mockResolvedValue(withImages);
    });

    it('create: uploads the chosen images right after the product is created', async () => {
      const user = userEvent.setup();
      mocked.createProduct.mockResolvedValue({ ...PRODUCTS[0]!, id: 'new1', sku: 'PROD-N' });
      mocked.uploadProductImages.mockResolvedValue(withImages);
      renderApp(<Products />);
      await screen.findByText('Wireless Mouse');
      await user.click(screen.getByRole('button', { name: /Add Product/ }));
      await user.type(screen.getByLabelText('SKU'), 'PROD-N');
      await user.type(screen.getByLabelText('Name'), 'New');
      await user.type(screen.getByLabelText('Price (INR)'), '10');
      await user.upload(screen.getByLabelText('Images (optional) file input'), [png('a.png'), png('b.png')]);
      await user.click(screen.getByRole('button', { name: 'Add product' }));
      await waitFor(() => expect(mocked.uploadProductImages).toHaveBeenCalled());
      const [id, files] = mocked.uploadProductImages.mock.calls[0]!;
      expect(id).toBe('new1');
      expect((files as File[]).map((f) => f.name)).toEqual(['a.png', 'b.png']);
    });

    it('edit: shows current images and applies removals, new uploads and a new primary on save, in that order', async () => {
      const user = userEvent.setup();
      const order: string[] = [];
      mocked.deleteProductImage.mockImplementation(async () => { order.push('delete'); return withImages; });
      mocked.uploadProductImages.mockImplementation(async () => { order.push('upload'); return withImages; });
      mocked.setPrimaryImage.mockImplementation(async () => { order.push('primary'); return withImages; });
      renderApp(<Products />);
      await user.click(await screen.findByRole('button', { name: 'Edit Wireless Mouse' }));
      expect(screen.getAllByTestId('existing-image')).toHaveLength(3);
      expect(screen.getByLabelText('Make image 1 primary')).toBeChecked();

      await user.click(screen.getByLabelText('Make image 3 primary'));
      await user.click(screen.getByRole('button', { name: 'Remove image 2' }));
      expect(screen.getByText('Will be removed')).toBeInTheDocument();
      await user.upload(screen.getByLabelText('Add more images file input'), [png('new.png')]);
      expect(mocked.deleteProductImage).not.toHaveBeenCalled(); // nothing is sent until Save

      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      await waitFor(() => expect(order).toEqual(['delete', 'upload', 'primary']));
      expect(mocked.deleteProductImage.mock.calls[0]?.slice(0, 2)).toEqual(['id-PROD-A', 'img2']);
      expect(mocked.setPrimaryImage.mock.calls[0]?.slice(0, 2)).toEqual(['id-PROD-A', 'img3']);
    });

    it('edit: saving without touching images makes no image API calls', async () => {
      const user = userEvent.setup();
      renderApp(<Products />);
      await user.click(await screen.findByRole('button', { name: 'Edit Wireless Mouse' }));
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      await waitFor(() => expect(mocked.updateProduct).toHaveBeenCalled());
      expect(mocked.deleteProductImage).not.toHaveBeenCalled();
      expect(mocked.uploadProductImages).not.toHaveBeenCalled();
      expect(mocked.setPrimaryImage).not.toHaveBeenCalled();
    });

    it('edit: Undo keeps an image marked for removal, and cancel sends nothing', async () => {
      const user = userEvent.setup();
      renderApp(<Products />);
      await user.click(await screen.findByRole('button', { name: 'Edit Wireless Mouse' }));
      await user.click(screen.getByRole('button', { name: 'Remove image 2' }));
      await user.click(screen.getByRole('button', { name: 'Keep image 2' }));
      expect(screen.queryByText('Will be removed')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(mocked.deleteProductImage).not.toHaveBeenCalled();
      expect(mocked.updateProduct).not.toHaveBeenCalled();
    });
  });

  describe('pagination', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ ...PRODUCTS[2]!, id: `id-${i}`, sku: `SKU-${String(i).padStart(2, '0')}`, name: `Item ${i}` }));
    const serve = (q: { search?: string; page?: number; limit?: number } = {}) => {
      const page = q.page ?? 1, limit = q.limit ?? 12;
      return Promise.resolve({ products: many.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: many.length, totalPages: Math.ceil(many.length / limit) } });
    };

    it('requests the first page, shows the page size, and moves between pages', async () => {
      const user = userEvent.setup();
      mocked.products.mockImplementation(serve);
      renderApp(<Products />);
      expect(await screen.findByText('Item 0')).toBeInTheDocument();
      expect(mocked.products).toHaveBeenLastCalledWith({ search: '', page: 1, limit: 12 });
      expect(screen.getAllByRole('article')).toHaveLength(12);
      expect(screen.getByText('1–12 of 30')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();

      await user.click(screen.getByRole('button', { name: 'Next page' }));
      expect(await screen.findByText('Item 12')).toBeInTheDocument();
      expect(mocked.products).toHaveBeenLastCalledWith({ search: '', page: 2, limit: 12 });
      expect(screen.getByText('13–24 of 30')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Next page' }));
      expect(await screen.findByText('Item 24')).toBeInTheDocument();
      expect(screen.getAllByRole('article')).toHaveLength(6);
      expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    });

    it('goes back to page 1 when the search changes', async () => {
      const user = userEvent.setup();
      mocked.products.mockImplementation(serve);
      renderApp(<Products />);
      await screen.findByText('Item 0');
      await user.click(screen.getByRole('button', { name: 'Next page' }));
      await screen.findByText('Item 12');
      await user.type(screen.getByLabelText('Search products'), 'Item');
      await waitFor(() => expect(mocked.products).toHaveBeenLastCalledWith({ search: 'Item', page: 1, limit: 12 }));
    });
  });

  it('catalogue cards request a card-sized variant in a uniform 4:3 box', async () => {
    const withImg = { ...PRODUCTS[0]!, images: [{ id: 'i1', url: '/uploads/a.png', position: 0 }], imageUrl: '/uploads/a.png' };
    mocked.products.mockResolvedValue(productPage([withImg, PRODUCTS[1]!]));
    renderApp(<Products />);
    const img = await screen.findByRole('img', { name: 'Wireless Mouse' });
    expect(img).toHaveAttribute('src', '/uploads/a.png?w=640');
    expect(img).toHaveAttribute('srcset', '/uploads/a.png?w=320 320w, /uploads/a.png?w=640 640w, /uploads/a.png?w=1280 1280w');
    expect(img).toHaveAttribute('sizes');
    expect(img.className).toContain('aspect-[4/3]');
    expect(img.className).toContain('object-cover');
    // a product without an image gets a placeholder of the same shape
    expect(screen.getByRole('img', { name: 'Mechanical Keyboard (no image)' }).className).toContain('aspect-[4/3]');
  });
});
