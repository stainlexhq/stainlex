/**
 * Makes an address as a link needs it.
 *
 * @param text - what somebody typed.
 * @returns the address: one without its beginning gets `https://`, or `mailto:` for an email.
 */
export function toWholeAddress(text: string): string {
  if (text === '' || /^[a-z][a-z\d+.-]*:/i.test(text)) {
    return text;
  }
  return /^[^\s/@]+@[^\s/@]+$/.test(text) ? `mailto:${text}` : `https://${text}`;
}
