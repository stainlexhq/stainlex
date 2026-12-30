import { StatusMailVerdict } from '@stainlex/status';

import {
  badAddressCodes,
  badAddressPattern,
  connectionFailureCodes,
  enhancedCodePattern,
  messageCommands,
  queueReplyCodes,
  sendingLimitPattern,
} from '../constants/smtp-refusals.constant.js';

/** The first SMTP reply code of a final refusal. */
const firstFinalReplyCode = 500;

/** How much of a reply is read for its words. A line of one has 512 characters at most (RFC 5321 §4.5.3.1.5). */
const readReplyLength = 2000;

const { never, pause, tryLater, uncertain } = StatusMailVerdict;

/** @returns a field of an error that has it as text; empty when it has not. */
function readText(failure: Error, field: 'code' | 'command' | 'response'): string {
  const value: unknown = Reflect.get(failure, field);
  return typeof value === 'string' ? value : '';
}

/**
 * Says what follows from a send that failed (F50, design part 2 §10.2).
 *
 * @remarks
 * Providers word their refusals differently, and a wrong guess is dear in two ways: one that takes a limit for a bad address puts
 * every subscriber aside, and one that takes a bad address for a limit stops the queue. So both need a sign that is known, and
 * whatever has none counts as temporary, for this message alone.
 *
 * @param failure - what `nodemailer` rejected with.
 * @param recipient - to whom the message went. A server repeats the address, and it can read like a limit, as `daily@corp.example` does.
 * @param isWholeSent - whether the server had the whole message by then.
 * @returns the verdict; never `accepted`.
 */
export function resolveSmtpVerdict(
  failure: unknown,
  recipient: string,
  isWholeSent: boolean,
): StatusMailVerdict {
  if (!(failure instanceof Error)) return tryLater;
  const reply = readText(failure, 'response');
  if (reply !== '') return resolveReplyVerdict(reply, recipient, readText(failure, 'command'));
  if (isWholeSent) return uncertain;
  return connectionFailureCodes.has(readText(failure, 'code')) ? pause : tryLater;
}

/** @returns a text without a word, wherever that stands by itself. */
function removeWord(text: string, word: string): string {
  if (word === '') return text;
  const pattern = word.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const wholeWord = String.raw`(?<![\p{L}\p{N}])${pattern}(?![\p{L}\p{N}])`;
  return text.replace(new RegExp(wholeWord, 'giu'), ' ');
}

/**
 * Cuts a reply to what is read for its words: the time of the patterns that take the names out grows with the square of a long
 * word, and nothing else is sent meanwhile.
 *
 * @returns the start of the reply, without a word that the cut goes through: half an address could read like a limit.
 */
function cutReply(reply: string): string {
  if (reply.length <= readReplyLength) return reply;
  const start = reply.slice(0, readReplyLength);
  return start.slice(0, Math.max(start.lastIndexOf(' '), 0));
}

/** @returns a reply without whatever names somebody: addresses, what stands in angle brackets, and hosts. */
function removeNames(reply: string, recipient: string): string {
  return removeWord(reply.replace(/<[^>]*>/g, ' '), recipient)
    .replace(/[^\s@]+@[^\s@]+/g, ' ')
    .replace(/\b(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*\b/gi, ' ');
}

/** @returns what follows from a refusal of the server in words. */
function resolveReplyVerdict(reply: string, recipient: string, command: string): StatusMailVerdict {
  const replyCode = Number.parseInt(reply, 10);
  const isAboutUs = !messageCommands.has(command) || queueReplyCodes.has(replyCode);
  const words = removeNames(cutReply(reply), recipient);
  // A person's name can be any word. It is taken out for this one question only: "no such user" must stay whole for `user@corp.example`.
  const name = recipient.slice(0, recipient.lastIndexOf('@'));
  if (isAboutUs || sendingLimitPattern.test(removeWord(words, name))) return pause;
  const enhancedCode = enhancedCodePattern.exec(reply)?.[1];
  const isBadAddress =
    enhancedCode === undefined ? badAddressPattern.test(words) : badAddressCodes.has(enhancedCode);
  return replyCode >= firstFinalReplyCode && isBadAddress ? never : tryLater;
}
