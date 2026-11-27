export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'INVALID_JSON'
  | 'NOT_FOUND'
  | 'PRODUCT_NOT_FOUND'
  | 'ORDER_NOT_FOUND'
  | 'CUSTOMER_NOT_FOUND'
  | 'CUSTOMER_DETAILS_INCOMPLETE'
  | 'EXPORT_TOO_LARGE'
  | 'IMAGE_NOT_FOUND'
  | 'INVALID_IMAGE'
  | 'IMAGE_LIMIT_EXCEEDED'
  | 'SKU_ALREADY_EXISTS'
  | 'CUSTOMER_EMAIL_EXISTS'
  | 'CUSTOMER_HAS_ORDERS'
  | 'INSUFFICIENT_STOCK'
  | 'INVALID_STATUS_TRANSITION'
  | 'ORDER_NOT_CANCELLABLE'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
