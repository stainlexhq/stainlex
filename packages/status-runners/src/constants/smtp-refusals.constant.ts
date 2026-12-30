/** The SMTP commands whose refusal is about this message or its reader. Any other is about us, and so about every message. */
export const messageCommands: ReadonlySet<string> = new Set(['RCPT TO', 'DATA']);

/**
 * Reply codes that are about us at any command: the server closes the conversation (RFC 5321 §3.8), or wants a login first
 * (RFC 4954 §6).
 */
export const queueReplyCodes: ReadonlySet<number> = new Set([421, 530]);

/** What `nodemailer` calls a failure without a reply when the server could not be reached, or broke off. Its login failures are here too. */
export const connectionFailureCodes: ReadonlySet<string> = new Set([
  ...['ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'EDNS', 'ETLS', 'EPROTOCOL'],
  ...['EAUTH', 'ENOAUTH', 'EABORT'],
]);

/** An enhanced status code (RFC 3463) in a reply: its class, subject and detail. */
export const enhancedCodePattern = /\b[245]\.(\d{1,3}\.\d{1,3})\b/;

/**
 * The enhanced codes, without their class, by which an address is bad for good: no such mailbox, system or address, one that has
 * moved, a domain that takes no mail (RFC 7505), and a mailbox that is switched off. `1.7` and `1.8` are about the sender.
 */
export const badAddressCodes: ReadonlySet<string> = new Set([
  ...['1.1', '1.2', '1.3', '1.6', '1.10', '2.1'],
]);

/** The words for the same, of a server that sends no enhanced code. */
export const badAddressPattern =
  /\b(?:no such|unknown|invalid|non-?existent) (?:user|recipient|mailbox|address|account)\b|\b(?:user|recipient|mailbox|address|account)\b.{0,40}\b(?:unknown|not found|does(?: not|n't) exist|disabled)\b/i;

/**
 * Words of a limit on what we send, whatever the reply code: Amazon SES says "454 Throttling failure: Daily message quota exceeded",
 * and Gmail "550 5.4.5 Daily user sending limit exceeded", which looks like a refusal for good. A mailbox that is full has a quota as
 * well, so the word alone is not enough.
 */
export const sendingLimitPattern =
  /\bthrottl|\bslow(?:ing)? down\b|\b(?:daily|hourly|monthly)\b|\bper (?:day|hour|minute|second)\b|\b(?:sending|submission|relay|message) ?(?:rate|quota)|\b(?:rate|sending|relay) limit|\btoo many (?:messages|emails|connections|requests|login attempts)\b|\bmaximum credits\b/i;
