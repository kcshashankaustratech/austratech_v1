import { sendMail } from '../../utils/mailer.js';
import { getSettings } from '../settings/settings.routes.js';

/** Collapse line breaks so a single-line field cannot fake extra lines in the email. */
const line = (value) => value.replace(/\s+/g, ' ');

export const notificationEmail = ({ name, email, phone, company, message }) => ({
  subject: 'New website enquiry', // fixed: visitor input never goes into mail headers
  replyTo: email,
  text: [
    `Name: ${line(name)}`,
    `Email: ${email}`,
    `Phone: ${line(phone)}`,
    `Company: ${line(company)}`,
    '',
    'Message:',
    message,
  ].join('\n'),
});

/** Best effort: the enquiry is already saved, so a mail problem is logged and never fails the request. */
export async function notifyTeam(enquiry, log) {
  const failed = (err) => log.error({ err }, 'Enquiry notification failed');
  try {
    const { enquiryRecipient: to } = await getSettings();
    if (!to) return log.warn('No enquiryRecipient in settings: enquiry notification not sent');
    sendMail({ to, ...notificationEmail(enquiry) }).catch(failed); // not awaited: visitors do not wait for the provider
  } catch (err) {
    failed(err);
  }
}
