import type { IStatusModule } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { ISecretSource } from '../ports/secret-source.port.js';

/**
 * Everything `createStatusServerModule` is built from (F50, design part 1 §3): the rules of the page and the ports core
 * binds to their adapters.
 *
 * @remarks
 * The mailer, the sign-in methods, the team alerters and the DNS lookup join when their first service lands.
 */
export interface IStatusServerModuleParts {
  /** The rules, the renderer and the publisher the admin works through. */
  statusModule: IStatusModule;
  /** The only source of the current time. */
  clock: IClock;
  /**
   * For ids and for spreading times only. It never makes a secret: session, sign-in, API and unsubscribe tokens come from
   * `secretSource`, because this port does not promise to be a cryptographic source.
   */
  random: IRandom;
  /** Makes every secret. */
  secretSource: ISecretSource;
}
