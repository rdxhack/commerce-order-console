import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.path} not found`));
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error); // e.g. a streamed download already started: let Express close the connection
  let appError: AppError;
  if (error instanceof AppError) appError = error;
  else if (error instanceof ZodError) {
    appError = new AppError(400, 'VALIDATION_ERROR', error.issues[0]?.message ?? 'Invalid request data', {
      issues: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  } else if (error?.name === 'MulterError') {
    const message = error.code === 'LIMIT_FILE_SIZE' ? 'Each image must be 5 MB or smaller' : 'Upload between 1 and 5 images at a time using the "images" field';
    appError = new AppError(400, 'INVALID_IMAGE', message);
  } else if (error?.type === 'entity.parse.failed') appError = new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  else if (error?.status === 404 || error?.code === 'ENOENT') appError = new AppError(404, 'NOT_FOUND', 'File not found'); // express.static miss
  else if (error?.type === 'entity.too.large') appError = new AppError(400, 'VALIDATION_ERROR', 'Request body is too large');
  else {
    // Log server-side only; never leak stack traces or DB messages to clients.
    console.error('[unexpected]', error);
    appError = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
  }
  res.status(appError.status).json({
    success: false,
    error: { code: appError.code, message: appError.message, ...(appError.details !== undefined && { details: appError.details }) },
  });
};
