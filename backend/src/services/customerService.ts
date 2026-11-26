import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../db.js';
import { AppError } from '../utils/errors.js';
import { toCustomerDto } from '../utils/serializers.js';
import type { createCustomerSchema, updateCustomerSchema } from '../validators/schemas.js';

type CreateInput = z.infer<typeof createCustomerSchema>;
type UpdateInput = z.infer<typeof updateCustomerSchema>;

const emailConflict = (email?: string) => new AppError(409, 'CUSTOMER_EMAIL_EXISTS', 'A customer with this email already exists', email ? { email } : undefined);
const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export async function listCustomers(query: { search?: string; page: number; limit: number }) {
  const where: Prisma.CustomerWhereInput = query.search
    ? { OR: [{ name: { contains: query.search, mode: 'insensitive' } }, { email: { contains: query.search, mode: 'insensitive' } }, { phone: { contains: query.search } }] }
    : {};
  const [total, customers] = await prisma.$transaction([
    prisma.customer.count({ where }),
    prisma.customer.findMany({ where, include: { _count: { select: { orders: true } } }, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
  ]);
  return {
    customers: customers.map((c) => ({ ...toCustomerDto(c), orderCount: c._count.orders })),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
  };
}

export async function getCustomer(id: string) {
  const customer = await prisma.customer.findUnique({ where: { id }, include: { _count: { select: { orders: true } } } });
  if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
  const spent = await prisma.order.aggregate({ where: { customerId: id, status: { not: 'CANCELLED' } }, _sum: { totalAmount: true } });
  return { ...toCustomerDto(customer), orderCount: customer._count.orders, totalSpent: (spent._sum.totalAmount ?? new Prisma.Decimal(0)).toFixed(2) };
}

export async function createCustomer(input: CreateInput) {
  try {
    const c = await prisma.customer.create({ data: input });
    return { ...toCustomerDto(c), orderCount: 0, totalSpent: '0.00' };
  } catch (e) {
    if (isUniqueViolation(e)) throw emailConflict(input.email);
    throw e;
  }
}

export async function updateCustomer(id: string, input: UpdateInput) {
  try {
    await prisma.customer.update({ where: { id }, data: input });
  } catch (e) {
    if (isUniqueViolation(e)) throw emailConflict(input.email);
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
    throw e;
  }
  return getCustomer(id);
}

/** Customers with order history cannot be deleted (it would orphan orders); the FK is RESTRICT as a backstop. */
export async function deleteCustomer(id: string) {
  const customer = await getCustomer(id);
  if (customer.orderCount > 0) {
    throw new AppError(409, 'CUSTOMER_HAS_ORDERS', `${customer.name} has ${customer.orderCount} order(s) and cannot be deleted`, { orderCount: customer.orderCount });
  }
  try {
    await prisma.customer.delete({ where: { id } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003') throw new AppError(409, 'CUSTOMER_HAS_ORDERS', 'Customer has orders and cannot be deleted'); // raced with a new order
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
    throw e;
  }
  return { id };
}
