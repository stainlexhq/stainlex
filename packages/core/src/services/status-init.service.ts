import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { s3StoreVariables } from '@stainlex/monitor-runners';
import {
  type IStatusInitAddresses,
  resolveInitAddresses,
  statusStartCommand,
} from '@stainlex/status';
import { StoreCredentialsService } from '@stainlex/status-runners';

import { StatusFilesExistException } from '../exceptions/status-files-exist.exception.js';
import type { IStatusInitOutcome } from '../interfaces/i-status-init-outcome.js';
import type { IStatusInitParts } from '../interfaces/i-status-init-parts.js';
import type { IStatusInitRequest } from '../interfaces/i-status-init-request.js';
import type { IStoreKey } from '../interfaces/i-store-key.js';

/**
 * Where a store of Amazon's is asked first. The SDK refuses to start without a region, and follows a bucket to its own
 * from any.
 */
const firstAmazonRegion = 'us-east-1';

/**
 * Sets up a status page in one run (F50, design part 1 §0.1): checks what was typed, asks for the store's key, tries the
 * store and the address, and writes the files.
 *
 * @remarks
 * The files are written last, so a run that finds the store wrong can be repeated. A wrong address stops nothing, since a
 * new name can take a while to work.
 */
export class StatusInitService {
  /** @param parts - the plan, the checks, the writer and the environment. */
  constructor(private readonly parts: IStatusInitParts) {}

  /**
   * Runs `status init`.
   *
   * @param request - the options, and the way to ask for the key.
   * @returns what was written and what to do next, or the Error that kept it from writing. No value of a key is in it.
   *   Rejects with `InitOptionInvalidException`, or with `StatusFilesExistException` when a file is in the way.
   */
  async init(request: IStatusInitRequest): Promise<IStatusInitOutcome> {
    const addresses = resolveInitAddresses(request);
    const { publicUrl, publishTo } = addresses;
    this.refuseExistingFiles(addresses);
    const variables = await this.resolveStoreVariables(request, publishTo);
    const diagnostics = await this.checkStore(addresses, variables);
    if (diagnostics.some(({ severity }) => severity === DiagnosticSeverity.error)) {
      return {
        plannedPaths: [],
        writtenPaths: [],
        diagnostics,
        isFailing: true,
        publicUrl,
        nextCommand: null,
      };
    }
    const outcome = this.parts.fileWriterService.writeAll(
      this.parts.initPlanService.plan(addresses, variables),
      false,
    );
    return {
      ...outcome,
      diagnostics: [...diagnostics, ...outcome.diagnostics],
      publicUrl,
      nextCommand: outcome.isFailing ? null : statusStartCommand,
    };
  }

  private refuseExistingFiles(addresses: IStatusInitAddresses): void {
    const { fileWriterService, initPlanService } = this.parts;
    const existingPaths = fileWriterService.findExistingPaths(initPlanService.plan(addresses, {}));
    if (existingPaths.length > 0) {
      throw new StatusFilesExistException(existingPaths);
    }
  }

  /** The variables the page's store is opened with: those that are set, and the key the person gives. */
  private async resolveStoreVariables(
    { askStoreKey }: IStatusInitRequest,
    publishTo: string,
  ): Promise<Readonly<Record<string, string>>> {
    const { storeVariables } = this.parts;
    const { accessKeyId, endpoint, region, secretAccessKey } = s3StoreVariables.page;
    if (!publishTo.startsWith('s3://')) {
      return storeVariables;
    }
    const isKeyKnown = accessKeyId in storeVariables || secretAccessKey in storeVariables;
    const variables =
      isKeyKnown || askStoreKey === null
        ? { ...storeVariables }
        : { ...storeVariables, ...this.toKeyVariables(await askStoreKey(), publishTo) };
    if (!(endpoint in variables) && !(region in variables)) {
      variables[region] = firstAmazonRegion;
    }
    return variables;
  }

  /** The variables of the answers that are not empty. */
  private toKeyVariables(key: IStoreKey, publishTo: string): Record<string, string> {
    const { accessKeyId, endpoint, secretAccessKey } = s3StoreVariables.page;
    const answers = {
      [endpoint]: this.toEndpoint(key.endpoint, publishTo),
      [accessKeyId]: key.accessKeyId,
      [secretAccessKey]: key.secretAccessKey,
    };
    return Object.fromEntries(Object.entries(answers).filter(([, value]) => value !== ''));
  }

  /** Completes an endpoint as people copy it: without `https://`, or with the bucket after it, as Cloudflare shows it. */
  private toEndpoint(endpoint: string, publishTo: string): string {
    if (endpoint === '') {
      return '';
    }
    const [bucket = ''] = publishTo.slice('s3://'.length).split('/');
    const address = (/^https?:\/\//.test(endpoint) ? endpoint : `https://${endpoint}`).replace(
      /\/$/,
      '',
    );
    return address.endsWith(`/${bucket}`) ? address.slice(0, -bucket.length - 1) : address;
  }

  /** What is wrong with the key as it stands, or else with the store and the address when they are tried. */
  private async checkStore(
    addresses: IStatusInitAddresses,
    variables: Readonly<Record<string, string>>,
  ): Promise<IDiagnostic[]> {
    const { publishTo } = addresses;
    const credentialFault = new StoreCredentialsService({
      read: (): Readonly<Record<string, string>> => variables,
    }).checkCredentials('page', publishTo);
    if (credentialFault?.severity === DiagnosticSeverity.error) {
      return [credentialFault];
    }
    const store = this.parts.openStore(publishTo, variables);
    return [
      ...(credentialFault === null ? [] : [credentialFault]),
      ...(await this.parts.initStoreCheckService.check(store, addresses)),
    ];
  }
}
