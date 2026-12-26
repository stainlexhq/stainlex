import type { IUnwritableShape } from '@stainlex/writer-kit';

import type { ISkippedMember } from '../interfaces/i-skipped-member.js';

/**
 * Says which methods and models the docs of one language leave out, and why (R80): those with the same reason together.
 *
 * @param target - the language's target.
 * @param members - what its SDK model leaves out.
 * @returns the sentence.
 */
export function toMembersLeftOutMessage(
  target: string,
  members: readonly ISkippedMember[],
): string {
  const namesByReason = new Map<string, string[]>();
  for (const { name, reason } of members) {
    namesByReason.set(reason, [...(namesByReason.get(reason) ?? []), `\`${name}\``]);
  }
  const parts = [...namesByReason].map(([reason, names]) => `${names.join(', ')} (${reason})`);
  return `The ${target} pages and samples of the docs leave out what the target cannot write yet: ${parts.join('; ')}.`;
}

/**
 * Says that the docs lack a language, and why (R80).
 *
 * @param target - the language's target.
 * @param shapes - what the target cannot write of its client or package.
 * @returns the sentence.
 */
export function toLanguageLeftOutMessage(
  target: string,
  shapes: readonly IUnwritableShape[],
): string {
  const reasons = new Set(shapes.map(({ userPhrase, description }) => userPhrase ?? description));
  return `The docs have no ${target} pages or samples, as the ${target} target cannot write this SDK yet: ${[...reasons].join('; ')}.`;
}
