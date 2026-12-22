import { AppError } from '../../core/AppError.js';

/**
 * Editorial workflow as data. Pure (no database), so every rule is unit-testable.
 *
 *   draft --submit--> in_review --approve--> approved --publish--> published
 *   in_review/approved --reject--> draft            published --unpublish--> archived
 *   draft/in_review/approved --archive--> archived  (editing an archived entry returns it to draft)
 *
 * `status` describes the WORKING copy. A published entry that is edited goes back to `draft` while its
 * last published snapshot (`live`) stays public until the new version is published or the entry is unpublished.
 */
export const STATUSES = Object.freeze(['draft', 'in_review', 'approved', 'published', 'archived']);
export const ACTIONS = Object.freeze(['submit', 'approve', 'reject', 'publish', 'unpublish', 'archive']);

/** Content permission each action needs (checked by the route guard, repeated here for allowedActions). */
export const ACTION_PERMISSION = Object.freeze({
  submit: 'edit', approve: 'approve', reject: 'approve', publish: 'publish', unpublish: 'publish', archive: 'edit',
});

/**
 * @param {{action: string, status: string, isLive: boolean, upToDate?: boolean, requireApproval: boolean, canApprove?: boolean}} p
 * `upToDate` = the live snapshot already equals the current working version (nothing new to publish).
 * @returns {{ok: true, to: string} | {ok: false, reason: string}}
 */
export function planTransition({ action, status, isLive, upToDate = false, requireApproval, canApprove = false }) {
  const no = (reason) => ({ ok: false, reason });
  const from = (...ok) => ok.includes(status);

  switch (action) {
    case 'submit':
      return from('draft') ? { ok: true, to: 'in_review' } : no(`Only drafts can be submitted for review (this entry is ${status})`);
    case 'approve':
      return from('in_review') ? { ok: true, to: 'approved' } : no(`Only entries in review can be approved (this entry is ${status})`);
    case 'reject':
      return from('in_review', 'approved') ? { ok: true, to: 'draft' } : no(`Only entries in review or approved can be sent back (this entry is ${status})`);
    case 'publish': {
      if (status === 'published' && upToDate) return no('This version is already published');
      if (!requireApproval) {
        return from('draft', 'in_review', 'approved') ? { ok: true, to: 'published' } : no(`An entry that is ${status} cannot be published. Restore it by editing first`);
      }
      if (from('approved')) return { ok: true, to: 'published' };
      // Someone who can approve may approve-and-publish in one step, but never skip review of a draft.
      if (from('in_review') && canApprove) return { ok: true, to: 'published' };
      return no(status === 'in_review' ? 'This entry must be approved before it is published' : 'This entry must be submitted and approved before it is published');
    }
    case 'unpublish':
      return isLive ? { ok: true, to: 'archived' } : no('This entry is not published');
    case 'archive':
      if (isLive) return no('Unpublish this entry before archiving it');
      return from('draft', 'in_review', 'approved') ? { ok: true, to: 'archived' } : no('This entry is already archived');
    default:
      return no(`Unknown action "${action}"`);
  }
}

/** Throws a 409 with the reason when the transition is not allowed. */
export function assertTransition(args) {
  const plan = planTransition(args);
  if (!plan.ok) throw AppError.conflict(plan.reason);
  return plan.to;
}
