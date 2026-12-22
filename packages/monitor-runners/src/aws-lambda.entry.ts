import { S3Client } from '@aws-sdk/client-s3';
import { GlobalMonotonicClock, NodeHttpRequester } from '@stainlex/monitor';

import * as monitorData from './monitor-data.mjs';
import { AwsSdkS3ObjectClient } from './services/aws-sdk.s3-object-client.js';
import { readS3ClientConfig } from './services/s3-client-config.function.js';
import { createLambdaHandler } from './services/aws-lambda.handler-factory.js';
import { NodemailerMailTransport } from './services/nodemailer.mail-transport.js';
import { NodeChildProcessRunner } from './services/node-child.process-runner.js';
import { ProcessRunnerEnvironment } from './services/process.runner-environment.js';

const environment = new ProcessRunnerEnvironment();

/**
 * The AWS Lambda entry (F48, M16 appendix §A.4): the runtime build bundles this file to
 * `dist/runtime/aws-lambda/index.mjs`, which the SAM template names as `index.handler`.
 *
 * @remarks
 * The parts are built here, at module load, so once per cold start, and a configuration that is not usable fails the
 * cold start with a message that names the variable, never its value. A scheduled invocation carries nothing the run
 * reads, so the handler takes no event. `handler` is the runtime's only export.
 *
 * @returns the run's totals: the checks, the failed ones, the Slack messages delivered and whether a lease was held.
 */
export const handler = createLambdaHandler(monitorData, environment, {
  s3Client: new AwsSdkS3ObjectClient(new S3Client(readS3ClientConfig(environment.read()))),
  httpRequester: new NodeHttpRequester(new GlobalMonotonicClock()),
  createMailTransport: (smtpUrlEnvName) =>
    new NodemailerMailTransport(
      smtpUrlEnvName,
      (variableName) => environment.read()[variableName] ?? null,
    ),
  processRunner: new NodeChildProcessRunner(environment),
});
