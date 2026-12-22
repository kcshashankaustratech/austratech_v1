import mongoose from 'mongoose';

/**
 * Runs fn(session) in a MongoDB transaction (needs a replica set; Atlas and docker-compose provide one).
 * The callback may be retried on transient errors, so keep side effects (audit, events, cache calls)
 * OUTSIDE it and run them after this resolves.
 */
export async function withTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await fn(session); });
    return result;
  } finally {
    await session.endSession();
  }
}
