import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { config } from '../../config/index.js';
import { AppError } from '../../core/AppError.js';
import { getType } from '../content-types/registry.service.js';
import { ContentEntry } from './contentEntry.model.js';
import { toPublic } from './serialize.js';

/**
 * Signed, time-limited preview links (requirements section 7). The token is bound to one entry and
 * grants read access to its WORKING copy, in the same shape the public site renders. It carries no
 * user identity and no admin privileges, and drafts remain absent from every public endpoint.
 */
const ALG = { algorithms: ['HS256'] };

export function signPreviewToken(entry) {
  const ttlSeconds = config.preview.ttlMinutes * 60;
  const token = jwt.sign({ typ: 'preview', t: entry.type }, config.preview.secret, {
    subject: String(entry._id),
    expiresIn: ttlSeconds,
    algorithm: 'HS256',
  });
  return {
    token,
    expiresAt: new Date(Date.now() + ttlSeconds * 1000),
    url: config.publicSiteUrl ? `${config.publicSiteUrl}/api/preview?token=${encodeURIComponent(token)}` : null,
  };
}

export async function readPreview(token) {
  let payload;
  try {
    payload = jwt.verify(token, config.preview.secret, ALG);
    if (payload.typ !== 'preview' || !mongoose.isValidObjectId(payload.sub)) throw new Error('bad');
  } catch {
    throw AppError.unauthorized('Preview link is invalid or has expired');
  }
  const entry = await ContentEntry.findOne({ _id: payload.sub, type: payload.t });
  if (!entry) throw AppError.notFound('Preview not found');
  const type = await getType(entry.type); // disabled/retired types are not previewable
  return { ...toPublic(type.definition, entry, 'working'), preview: true, status: entry.status, template: type.definition.presentation.detailTemplate ?? type.definition.presentation.listTemplate };
}
