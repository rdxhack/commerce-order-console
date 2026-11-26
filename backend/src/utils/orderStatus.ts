import type { OrderStatus } from '@prisma/client';

/** Single source of truth for the fulfilment state machine. */
export const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PLACED: ['PACKED', 'CANCELLED'],
  PACKED: ['SHIPPED', 'CANCELLED'],
  SHIPPED: [],
  CANCELLED: [],
};

export const canTransition = (from: OrderStatus, to: OrderStatus) => TRANSITIONS[from].includes(to);
export const canCancel = (from: OrderStatus) => canTransition(from, 'CANCELLED');
