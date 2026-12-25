import { Transform } from 'node:stream';

/**
 * The shortest value that is masked. A shorter one could be an ordinary word, and masking it would spoil the data it
 * occurs in.
 */
const minimumSecretLength = 8;

/** Hides the credentials of one call wherever they could reach the code or the model: as `*`, one for each byte. */
export class SecretMask {
  private readonly secrets = new Set<string>();

  /** Hides a value from now on, also the way it is written in a URL. */
  add(value: string): void {
    for (const form of [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)]) {
      if (form.length >= minimumSecretLength) {
        this.secrets.add(form);
      }
    }
  }

  /** Hides the values in a text. */
  maskText(text: string): string {
    let masked = text;
    for (const secret of this.secrets) {
      masked = masked.replaceAll(secret, () => '*'.repeat(Buffer.byteLength(secret)));
    }
    return masked;
  }

  /**
   * Creates a stream that hides the values in what passes through it, whatever the chunks they are split over. The
   * length stays the same, and a chunk is held back only as far as it may be the start of a value, so events that
   * arrive one by one leave one by one.
   */
  createStream(): Transform {
    const secrets = [...this.secrets].map((secret) => Buffer.from(secret));
    let held: Buffer = Buffer.alloc(0);
    return new Transform({
      transform: (chunk: Buffer, _encoding, done): void => {
        const bytes = Buffer.concat([held, chunk]);
        for (const secret of secrets) {
          for (let at = bytes.indexOf(secret); at !== -1; at = bytes.indexOf(secret, at + secret.length)) {
            bytes.fill('*', at, at + secret.length);
          }
        }
        const heldLength = Math.max(0, ...secrets.map((secret) => countStartAtEnd(bytes, secret)));
        held = bytes.subarray(bytes.length - heldLength);
        done(null, bytes.subarray(0, bytes.length - heldLength));
      },
      flush: (done): void => {
        done(null, held);
      },
    });
  }
}

/** Counts the bytes at the end of a chunk that could be the start of a value. */
function countStartAtEnd(bytes: Buffer, secret: Buffer): number {
  for (let length = Math.min(secret.length - 1, bytes.length); length > 0; length -= 1) {
    if (bytes.subarray(bytes.length - length).equals(secret.subarray(0, length))) {
      return length;
    }
  }
  return 0;
}
