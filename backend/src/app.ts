import cors from 'cors';
import express from 'express';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { imageVariantHandler } from './middleware/imageVariants.js';
import { createApiRouter } from './routes/index.js';
import { uploadDir } from './utils/images.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') ?? true, exposedHeaders: ['Content-Disposition', 'X-Total-Count'] }));
  app.use(express.json({ limit: '64kb' }));
  app.get('/uploads/:file', imageVariantHandler); // ?w=<width> resized variants; falls through to the original otherwise
  app.use('/uploads', express.static(uploadDir(), {
    fallthrough: false, immutable: true, maxAge: '1y', index: false, dotfiles: 'ignore', // hidden paths (e.g. the .cache folder) behave as if they do not exist (404)
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'), // filenames are unique UUIDs, so long caching is safe
  }));
  app.use('/api', createApiRouter());
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

export const app = createApp();
