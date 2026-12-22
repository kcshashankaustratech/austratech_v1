import mongoose from 'mongoose';
import { config } from '../config/index.js';
import { logger } from '../core/logger.js';

mongoose.set('strictQuery', true);
// Build indexes automatically in dev only; production indexes are managed via migrations.
mongoose.set('autoIndex', !config.isProd);

export async function connectDB(uri = config.db.uri) {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  mongoose.connection.on('error', (err) => logger.error({ err }, 'MongoDB error'));

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, maxPoolSize: 20 });
  logger.info({ db: mongoose.connection.name }, 'MongoDB connected');
  return mongoose.connection;
}

export async function disconnectDB() {
  await mongoose.disconnect();
}

/** 1 = connected */
export const dbState = () => mongoose.connection.readyState;
