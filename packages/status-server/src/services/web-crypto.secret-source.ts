import type { ISecretSource } from '../ports/secret-source.port.js';

/** 256 bits, as the design has it. */
const secretBytes = 32;

/** The adapter of `ISecretSource` for Node and Workers alike: Web Crypto's `getRandomValues`. */
export class WebCryptoSecretSource implements ISecretSource {
  /** @inheritdoc */
  createSecret(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(secretBytes));
    return btoa(String.fromCharCode(...bytes))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', '');
  }
}
