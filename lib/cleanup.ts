// Which inbox mail is junk. Decided by code, not by a model: a sender and subject pattern either matches or it
// does not, the same way every time, and it costs nothing. Three answers only.
//   junk  - safe to offer for deletion: bulk mail that asks nothing of anyone.
//   ask   - automated but possibly worth acting on. Never offered for deletion; it is named for the owner.
//   keep  - left alone and not mentioned.
// Nothing here deletes anything. Deletion is a separate, approved step, and it moves mail to Deleted Items.
import type { InboxMail } from './mail';

export type Verdict = { verdict: 'junk' | 'ask' | 'keep'; why: string };

// Senders whose mail is bulk by nature: job boards, applicant systems, webinar and campaign senders.
const BULK_SENDER = [
  /(^|[.@])jobs2web\.com$/i, /(^|[.@])myworkday\.com$/i, /(^|[.@])ccsend\.com$/i, /(^|[.@])zohocorp\.com$/i,
  /(^|[.@])mailchimp(app)?\.com$/i, /(^|[.@])sendgrid\.net$/i, /(^|[.@])indeed(email)?\.com$/i,
  /(^|[.@])linkedin\.com$/i, /(^|[.@])ziprecruiter\.com$/i, /(^|[.@])glassdoor\.com$/i, /(^|[.@])talent\.icims\.com$/i,
  /(^|[.@])greenhouse\.io$/i, /(^|[.@])lever\.co$/i, /(^|[.@])smartrecruiters\.com$/i, /(^|[.@])taleo\.net$/i,
  /(^|[.@])eventbrite\.com$/i, /(^|[.@])meetup\.com$/i, /(^|[.@])constantcontact\.com$/i,
];
// A no-reply address, whether that is the name before the @ or the domain after it.
const NO_REPLY = /(^|[.@_-])(no-?reply|do-?not-?reply|donotreply|unmonitored|mailer-daemon|postmaster|bounces?)([._-]|@|$)/i;
// Bulk-sounding names before the @, which on their own only mean "automated", not "junk".
const AUTOMATED_NAME = /^(notifications?|alerts?|newsletters?|news|marketing|updates?|info|support|noreply\d*)([^a-z@][^@]*)?@/i;
// Subjects that are plainly a job-search byproduct.
const JOB_NOISE = /\b(job alert|new jobs?|jobs matching|application (has been )?received|application confirmation|thank you for (applying|your application)|we are pursuing other candidates|your application (status|update))\b/i;
// Subjects that are plainly an invitation to something optional.
const INVITE_NOISE = /\b(webinar|register now|save (my|your) spot|one week (to go|away)|last chance to register|join us for|free training|community of practice)\b/i;
// Anything that touches money, access or a problem with an account is never offered for deletion, whoever sent it.
const SERIOUS = /\b(fraud|unauthorized|suspicious|security alert|password|verify your|verification|unable to verify|declined|past due|overdue|outstanding balance|invoice|payment|refund|chargeback|commission|hold|suspend(ed|ing)?|terminat(e|ed|ion)|cancel(l)?ed|expir(e|es|ed|ing)|deadline|subpoena|court|legal|audit|licen[sc]e|renewal|claim)\b/i;

export function classify(m: InboxMail, ownDomains: string[], ownAddresses: string[]): Verdict {
  const a = m.fromAddress;
  const subject = m.subject;
  const mine = ownAddresses.includes(a) || ownDomains.some((d) => a.endsWith('@' + d));
  // His own test and preview copies: the board's own noise and his marketing sent to himself.
  if (mine && /^(command board test|\[preview\]|suggested reply:|close of day|your week —|monday health —)/i.test(subject)) {
    return { verdict: 'junk', why: 'A copy the board or his own marketing sent to him' };
  }
  if (!m.read) return { verdict: 'keep', why: 'Unread: nobody has looked at it yet' };
  if (m.attach) return { verdict: 'keep', why: 'Has an attachment' };
  if (/@([a-z0-9-]+\.)*gov$/i.test(a)) return { verdict: 'keep', why: 'From a government address' };
  const bulk = BULK_SENDER.some((r) => r.test(a.split('@')[1] || '')) || NO_REPLY.test(a) || AUTOMATED_NAME.test(a);
  if (!bulk) return { verdict: 'keep', why: 'From a person, not a bulk sender' };
  if (SERIOUS.test(subject)) return { verdict: 'ask', why: 'Automated, but the subject touches money, access or a deadline' };
  if (JOB_NOISE.test(subject)) return { verdict: 'junk', why: 'A job board or applicant system notice' };
  if (INVITE_NOISE.test(subject)) return { verdict: 'junk', why: 'An invitation to something optional' };
  if (BULK_SENDER.some((r) => r.test(a.split('@')[1] || ''))) return { verdict: 'junk', why: 'A bulk campaign sender' };
  return { verdict: 'ask', why: 'Automated, but not a pattern the board recognises as junk' };
}
