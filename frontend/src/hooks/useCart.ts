import { useCallback, useMemo, useState } from 'react';
import type { Product } from '../types';
import { fromPaise, toPaise } from '../utils/format';

export interface CartLine { product: Product; quantity: number }

export function useCart() {
  const [lines, setLines] = useState<CartLine[]>([]);

  /** Adds (merging with an existing line) without exceeding known stock. */
  const add = useCallback((product: Product, quantity: number) => {
    setLines((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (!existing) return [...prev, { product, quantity: Math.min(quantity, product.stockQuantity) }];
      return prev.map((l) => (l.product.id === product.id ? { product, quantity: Math.min(l.quantity + quantity, product.stockQuantity) } : l));
    });
  }, []);
  const setQuantity = useCallback((productId: string, quantity: number) => {
    setLines((prev) => prev.map((l) => (l.product.id === productId ? { ...l, quantity: Math.max(1, Math.min(Math.floor(quantity) || 1, l.product.stockQuantity)) } : l)));
  }, []);
  const remove = useCallback((productId: string) => setLines((prev) => prev.filter((l) => l.product.id !== productId)), []);
  const clear = useCallback(() => setLines([]), []);

  const total = useMemo(() => fromPaise(lines.reduce((sum, l) => sum + toPaise(l.product.price) * l.quantity, 0)), [lines]);
  return { lines, add, setQuantity, remove, clear, total };
}
