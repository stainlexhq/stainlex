import type { IHttpRequester, IMailTransport } from '@stainlex/monitor';
import type { IProcessRunner } from '@stainlex/writer-kit';

import type { IS3ObjectClient } from './i-s3-object-client.js';

/**
 * The clients the Lambda runner's parts are built over (F48, M16 appendix §A.3): the entry binds the real ones, a spec
 * binds fakes, so no spec makes an AWS call, an HTTP call or starts Deno.
 */
export interface ILambdaRunnerAdapters {
  /** The bucket's client, for the state, the reports and the run history. */
  s3Client: IS3ObjectClient;
  /** Makes every check step's request and the Slack posts. */
  httpRequester: IHttpRequester;
  /** Builds the mail transport of one email channel over the variable that channel names for its SMTP URL. */
  createMailTransport: (smtpUrlEnvName: string) => IMailTransport;
  /** Starts the Deno process of a script. */
  processRunner: IProcessRunner;
}
