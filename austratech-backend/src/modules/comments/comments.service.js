import crypto from 'node:crypto';
import { config } from '../../config/index.js';
import { AppError } from '../../core/AppError.js';
import { pageMeta } from '../../core/response.js';
import { escapeRegex, parsePage } from '../../utils/schemas.js';
import { sendMail } from '../../utils/mailer.js';
import * as audit from '../audit/audit.service.js';
import { AUDIT } from '../audit/audit.actions.js';
import { ContentEntry } from '../content-engine/contentEntry.model.js';
import { refreshComments } from '../content-engine/revalidate.js';
import { findType } from '../content-types/registry.service.js';
import { getSettings } from '../settings/settings.routes.js';
import { Comment } from './comments.model.js';

const POST_TYPE = 'blog-post';
const SPAM_DAYS = 30;

/** Keyed hash: enough to spot repeat senders without storing the address. */
const hashIp = (ip) => crypto.createHmac('sha256', config.preview.secret).update(`comment-ip:${ip ?? ''}`).digest('hex');

/** The published blog post behind a slug. Unpublished, deleted and non-public posts are all "not found". */
async function livePost(slug) {
  const type = await findType(POST_TYPE);
  const post = type?.publiclyAvailable
    && await ContentEntry.findOne({ type: POST_TYPE, 'live.slug': slug, live: { $ne: null } }, '_id live.slug').lean();
  if (!post) throw AppError.notFound('Post not found');
  return post;
}

/** Tells the site that the approved comments of these posts changed. Best effort. */
async function refresh(postIds) {
  const type = await findType(POST_TYPE);
  if (!type) return;
  const posts = await ContentEntry.find({ _id: { $in: postIds }, live: { $ne: null } }, 'live.slug').lean();
  for (const post of posts) void refreshComments(type.definition, post.live.slug);
}

/** Best effort and not awaited by visitors: the comment is already saved. */
async function notifyTeam({ name, body, postSlug, status }, log) {
  const failed = (err) => log.error({ err }, 'Comment notification failed');
  try {
    const { enquiryRecipient: to } = await getSettings();
    if (!to) return log.warn('No enquiryRecipient in settings: comment notification not sent');
    sendMail({
      to,
      subject: 'New website comment', // fixed: visitor input never goes into mail headers
      text: [`Post: ${postSlug}`, `Name: ${name}`, `Status: ${status}`, '', body].join('\n'),
    }).catch(failed);
  } catch (err) {
    failed(err);
  }
}

export async function submit({ postSlug, name, email, comment }, { ip, userAgent, log }) {
  const post = await livePost(postSlug);
  const { commentsAutoApprove } = await getSettings();
  const doc = await Comment.create({
    post: post._id, postSlug, name, email, body: comment.replace(/\r\n?/g, '\n'),
    status: commentsAutoApprove === true ? 'approved' : 'pending',
    consentAt: new Date(), ipHash: hashIp(ip), userAgent: userAgent?.slice(0, 300),
  });
  if (doc.status === 'approved') await refresh([post._id]);
  await notifyTeam(doc, log);
}

/** Approved comments of a live post, oldest first. Never returns the email or anything about the sender. */
export async function listPublic({ postSlug, page, limit }) {
  const post = await livePost(postSlug);
  const filter = { post: post._id, status: 'approved' };
  const { skip } = parsePage({ page, limit });
  const [docs, total] = await Promise.all([
    Comment.find(filter, 'name body createdAt').sort({ createdAt: 1, _id: 1 }).skip(skip).limit(limit).lean(),
    Comment.countDocuments(filter),
  ]);
  return { items: docs.map((d) => ({ id: String(d._id), name: d.name, body: d.body, createdAt: d.createdAt })), meta: pageMeta({ page, limit, total }) };
}

/** Approved comment totals by post id, for the public blog list. */
export async function approvedCounts(postIds) {
  const rows = await Comment.aggregate([
    { $match: { post: { $in: postIds }, status: 'approved' } },
    { $group: { _id: '$post', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

/** Also for the dashboard (D1). */
export const pendingCount = () => Comment.countDocuments({ status: 'pending' });

/** Adds the post's title and state so a moderator knows what is being commented on. */
async function withPosts(docs) {
  const posts = await ContentEntry.find({ _id: { $in: docs.map((d) => d.post) } }, 'slug data.title live.slug').lean();
  const byId = new Map(posts.map((p) => [String(p._id), p]));
  return docs.map((doc) => {
    const p = byId.get(String(doc.post));
    return {
      ...doc.toJSON(),
      post: { id: String(doc.post), title: p?.data?.title ?? null, slug: p?.live?.slug ?? p?.slug ?? doc.postSlug, isLive: !!p?.live },
    };
  });
}

export async function listAdmin({ status, post, q, page, limit }) {
  const re = q && new RegExp(escapeRegex(q), 'i');
  const filter = { ...(status && { status }), ...(post && { post }), ...(re && { $or: [{ name: re }, { email: re }, { body: re }] }) };
  const { skip } = parsePage({ page, limit });
  const [docs, total] = await Promise.all([
    Comment.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
    Comment.countDocuments(filter),
  ]);
  return { items: await withPosts(docs), meta: pageMeta({ page, limit, total }) };
}

// The audit log is append-only, so it never holds the commenter's name, email or text (they must stay erasable).
const record = (action, c, targetId, metadata) =>
  audit.record({ actor: c.user, action, targetType: 'comment', targetId, metadata, ctx: c.audit });

const ACTION = { approved: AUDIT.COMMENT_APPROVED, rejected: AUDIT.COMMENT_REJECTED, spam: AUDIT.COMMENT_SPAM };
const notFound = () => AppError.notFound('Comment not found');

export async function moderate(id, status, c) {
  const doc = await Comment.findById(id);
  if (!doc) throw notFound();
  const from = doc.status;
  const now = new Date();
  // Marking spam twice must not push the deletion date back.
  const purgeAt = status === 'spam' ? doc.purgeAt ?? new Date(now.getTime() + SPAM_DAYS * 86_400_000) : undefined;
  doc.set({ status, purgeAt, moderatedBy: c.user._id, moderatedAt: now });
  await doc.save();
  await record(ACTION[status], c, doc._id, { postSlug: doc.postSlug, from });
  if (from === 'approved' || status === 'approved') await refresh([doc.post]);
  return (await withPosts([doc]))[0];
}

export async function remove(id, c) {
  const doc = await Comment.findByIdAndDelete(id);
  if (!doc) throw notFound();
  await record(AUDIT.COMMENT_DELETED, c, doc._id, { postSlug: doc.postSlug, from: doc.status });
  if (doc.status === 'approved') await refresh([doc.post]);
}

/** Privacy request: deletes every comment sent with this email address. */
export async function erase(email, c) {
  const visible = await Comment.distinct('post', { email, status: 'approved' });
  const { deletedCount } = await Comment.deleteMany({ email });
  await record(AUDIT.COMMENTS_ERASED, c, undefined, { count: deletedCount });
  if (visible.length) await refresh(visible);
  return { deleted: deletedCount };
}
