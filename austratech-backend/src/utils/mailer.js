import { config } from '../config/index.js';
import { logger } from '../core/logger.js';

/**
 * Transactional email abstraction. The provider (SES, Postmark, SMTP...) is an open
 * decision (requirements section 11). Until one is wired in, nothing is sent; in
 * development the message is logged so reset/invite links can be used locally.
 * Message bodies are never logged in production because they contain tokens.
 */
export async function sendMail({ to, subject, text, replyTo }) {
  if (config.isProd) {
    logger.warn({ to, subject }, 'Email provider not configured: message not sent');
    return;
  }
  logger.info({ to, subject, text, replyTo }, 'DEV email (not sent)');
}
