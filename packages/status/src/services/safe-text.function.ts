/** A web, SMTP or other address with a scheme. It can hold a login, or be a secret as a whole, as a Slack webhook is. */
const urlPattern = /\b[a-z][a-z0-9+.-]{0,20}:\/\/[^\s<>"']+/giu;

/** An email address, its `@` percent-encoded or not. The name's length is bounded, so the time stays proportional. */
const emailAddressPattern =
  /(?:"[^"\n]{0,64}"|[^\s<>()[\],;:"@]{1,256})(?:@|%40)(?:\[[^\]\s]{1,64}\]|[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*)/giu;

/** Line breaks, control characters and characters nobody sees: they would start a second line, or hide something. */
const unprintablePattern = /[\s\p{Cc}\p{Cf}]+/gu;

/** The longest text kept, in characters: enough for a provider's whole sentence. */
const maximumLength = 300;

/**
 * Makes a text from outside, such as a mail provider's refusal, safe for a log line, an error or a message to the team
 * (F50, design part 3 §17).
 *
 * @remarks
 * It hides too much rather than too little: every email address and every address with a scheme goes, whoever it belongs
 * to. A host name or an IP address of a server stays, because it says what could not be reached.
 *
 * @param text - the text.
 * @param secrets - values to remove wherever they stand, such as a password; an empty one is ignored.
 * @returns one line of at most 300 characters.
 */
export function toSafeText(text: string, secrets: readonly string[] = []): string {
  const withoutSecrets = secrets
    .filter((secret) => secret !== '')
    .sort((left, right) => right.length - left.length)
    .reduce((redacted, secret) => redacted.replaceAll(secret, '[secret]'), text);
  const line = withoutSecrets
    .replace(unprintablePattern, ' ')
    .replace(urlPattern, '[address]')
    .replace(emailAddressPattern, '[address]')
    .trim();
  const characters = Array.from(line);
  return characters.length > maximumLength
    ? `${characters.slice(0, maximumLength - 1).join('')}…`
    : line;
}
