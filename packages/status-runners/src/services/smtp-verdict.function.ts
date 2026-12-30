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
 * @param isWholeSent - whether the server had the whole message by then.
 * @returns the verdict; never `accepted`.
 */
export function resolveSmtpVerdict(failure: unknown, isWholeSent: boolean): StatusMailVerdict {
  if (!(failure instanceof Error)) return tryLater;
  const reply = readText(failure, 'response');
  if (reply !== '') return resolveReplyVerdict(reply, readText(failure, 'command'));
  if (isWholeSent) return uncertain;
  return connectionFailureCodes.has(readText(failure, 'code')) ? pause : tryLater;
}

/** @returns what follows from a refusal of the server in words. */
function resolveReplyVerdict(reply: string, command: string): StatusMailVerdict {
  const replyCode = Number.parseInt(reply, 10);
  const isAboutUs = !messageCommands.has(command) || queueReplyCodes.has(replyCode);
  if (isAboutUs || sendingLimitPattern.test(reply)) return pause;
  const enhancedCode = enhancedCodePattern.exec(reply)?.[1];
  const isBadAddress =
    enhancedCode === undefined ? badAddressPattern.test(reply) : badAddressCodes.has(enhancedCode);
  return replyCode >= firstFinalReplyCode && isBadAddress ? never : tryLater;
}
