/** The longest address that mail knows (RFC 5321 §4.5.3.1). */
const longestAddress = 254;

/** The longest name in one. */
const longestName = 64;

/**
 * The name before the `@`: the characters of the HTML standard's own check of an email field, with no dot at an end and no two
 * together. No quote, comma, bracket or control character, so one address can never become two, or a header.
 */
const namePattern = /^[\w!#$%&'*+/=?^`{|}~-]+(?:\.[\w!#$%&'*+/=?^`{|}~-]+)*$/;

/** What a host is typed with. Anything else, such as a port or a path, would change how it is read. */
const typedHostPattern = /^[\p{L}\p{M}\p{N}.-]+$/u;

/** What many mail servers ignore: a tag at the end of the name. A name that is nothing else is left as it is. */
const tagPattern = /(?<=^[^+@]+)\+[^@]*(?=@)/;

/** One word of a host. */
const hostWordPattern = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/;

/**
 * @returns the host as the DNS has it, such as `xn--bcher-kva.example`; `null` for none, for a name of the local network and
 *   for an IP address, which a mail server would take for its own.
 */
function toHostName(typedHost: string): string | null {
  const address = `http://${typedHost}`;
  if (!typedHostPattern.test(typedHost) || !URL.canParse(address)) return null;
  const { hostname } = new URL(address);
  const words = hostname.split('.');
  const isPublicName =
    words.length > 1 &&
    words.every((word) => hostWordPattern.test(word)) &&
    /[a-z]/.test(words.at(-1) ?? '');
  return isPublicName ? hostname : null;
}

/**
 * Reads the email address that somebody signs up with (F50, design part 2 §10.1).
 *
 * @param typed - what a stranger typed.
 * @returns the address in the one spelling the database has, in lower case, so that one mailbox is one subscriber; `null` when
 *   it is no address that this server should ever write to.
 * @remarks
 * It is stricter than what an owner types for a member of the team: anybody can send anything here, and mail goes to it.
 */
export function toSubscriberAddress(typed: string): string | null {
  const [name = '', typedHost = '', ...rest] = typed.trim().split('@');
  if (rest.length > 0 || name.length > longestName || !namePattern.test(name)) return null;
  const host = toHostName(typedHost);
  if (host === null) return null;
  const address = `${name.toLowerCase()}@${host}`;
  return address.length > longestAddress ? null : address;
}

/**
 * Finds the mailbox behind an address, to count the mails to it (F50, design part 2 §10.1). Everything else goes by the address
 * as it is: at some providers `ada+work@example.com` is somebody else than `ada@example.com`.
 *
 * @param address - the address, as {@link toSubscriberAddress} gives it.
 * @returns the address without a tag, such as `ada@example.com`.
 */
export function toCountedMailbox(address: string): string {
  return address.replace(tagPattern, '');
}
