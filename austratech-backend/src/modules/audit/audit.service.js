import { AuditLog } from './audit.model.js';
import { logger } from '../../core/logger.js';
import { escapeRegex, parsePage } from '../../utils/schemas.js';

/** Request context captured for audit entries. */
export const ctxFrom = (req) => ({
  ip: req.ip,
  userAgent: req.get('user-agent')?.slice(0, 300),
  requestId: req.id,
});

/**
 * Records an event. Auditing must never break the request, so failures are logged, not thrown.
 * @param {{actor?: object, action: string, outcome?: string, targetType?: string, targetId?: any,
 *          metadata?: object, ctx?: object}} e
 */
export async function record({ actor, action, outcome = 'success', targetType, targetId, metadata, ctx = {} }) {
  try {
    await AuditLog.create({
      actor: actor?._id ?? actor?.id ?? null,
      actorEmail: actor?.email,
      action,
      outcome,
      targetType,
      targetId: targetId != null ? String(targetId) : undefined,
      metadata,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      requestId: ctx.requestId,
    });
  } catch (err) {
    logger.error({ err, action }, 'Failed to write audit log');
  }
}

export async function list({ page, limit, actor, action, targetType, targetId, outcome, from, to }) {
  const filter = {};
  if (actor) filter.actor = actor;
  if (action) filter.action = new RegExp(`^${escapeRegex(action)}`);
  if (targetType) filter.targetType = targetType;
  if (targetId) filter.targetId = targetId;
  if (outcome) filter.outcome = outcome;
  if (from || to) filter.createdAt = { ...(from && { $gte: from }), ...(to && { $lte: to }) };

  const { skip } = parsePage({ page, limit });
  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean({ virtuals: false }),
    AuditLog.countDocuments(filter),
  ]);
  return { items: items.map(({ _id, __v, ...rest }) => ({ id: _id.toString(), ...rest })), total };
}
