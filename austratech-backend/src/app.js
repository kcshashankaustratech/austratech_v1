import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { config } from './config/index.js';
import { logger } from './core/logger.js';
import { requestId } from './middlewares/requestId.js';
import { globalLimiter } from './middlewares/rateLimiter.js';
import { notFound } from './middlewares/notFound.js';
import { errorHandler } from './middlewares/errorHandler.js';
import routes from './routes/index.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind a reverse proxy / load balancer

  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => req.id, quietReqLogger: true }));
  app.use(helmet());
  app.use(
    cors({
      origin(origin, cb) {
        // Allow server-to-server calls (no Origin) and whitelisted browser origins only
        if (!origin || config.cors.origins.includes(origin)) return cb(null, true);
        cb(null, false);
      },
      credentials: true,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());
  // Local media only; with S3 the bucket/CDN serves files. Mounted before the API rate limit.
  if (config.media.driver === 'local') {
    app.use('/uploads', express.static(config.media.localDir, {
      index: false, maxAge: '1y', immutable: true,
      setHeaders: (res) => res.set('Cross-Origin-Resource-Policy', 'cross-origin'),
    }));
  }
  app.use(globalLimiter);

  app.use(config.apiPrefix, routes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
