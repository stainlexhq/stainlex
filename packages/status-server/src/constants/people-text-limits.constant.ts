/** The most characters of what an owner types about people and keys. */
export const peopleTextLimits = {
  /** What a person or a key is called. */
  name: 100,
  /** The longest address that mail can be sent to (RFC 5321). */
  email: 254,
} as const;
