/**
 * Makes every secret of the status page (F50, design part 3 §15): session, sign-in, API, unsubscribe and suppression
 * values.
 *
 * @remarks
 * `IRandom` never makes one: it does not promise to be a cryptographic source. Nor does anything derive a secret from
 * another value, so there is no application secret to lose.
 */
export interface ISecretSource {
  /** @returns 256 new random bits as 43 characters that a cookie, a header and an address take as they are (base64url). */
  createSecret(): string;
}
