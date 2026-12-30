import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import {
  type IRunnerEnvironment,
  type IS3CallLimits,
  type IS3ObjectClient,
  type IS3StoreVariables,
  LazyAwsSdkS3ObjectClient,
  s3StoreVariables,
} from '@stainlex/monitor-runners';

import { parseStoreAddress } from './store-address.function.js';

/** What a store is for: the page, its backups, or the monitor's history. Each has variables of its own (X-1). */
export type StoreRole = keyof typeof s3StoreVariables;

/** What stops when a store cannot be opened, by the store's role; it begins the sentence. */
const partsByRole: Readonly<Record<StoreRole, string>> = {
  page: 'Publishing',
  backup: 'The backup',
  monitorHistory: "Reading the monitor's history",
};

/**
 * Opens each store of the status page with its own set of variables, and finds credentials that cannot work before a
 * call is made (F50, appendix §B, X-1, X-2).
 */
export class StoreCredentialsService {
  /** @param environment - gives the variables that are set, `AWS_REGION` among them. */
  constructor(private readonly environment: IRunnerEnvironment) {}

  /**
   * @param role - what the store is for.
   * @param limits - how long a call may take, where somebody waits for it.
   * @returns the store's S3 client; it reads the variables and loads the SDK at its first call, and rejects each call
   *   while the store has only half a key pair.
   */
  createS3Client(role: StoreRole, limits?: IS3CallLimits): IS3ObjectClient {
    return new LazyAwsSdkS3ObjectClient(this.environment, s3StoreVariables[role], limits);
  }

  /**
   * Checks what can be known of a store's credentials without a call.
   *
   * @param role - what the store is for.
   * @param address - the store's address, as `status.yml` gives it.
   * @returns a `Status/SecretMissing` Error that names the missing half of a key pair, a `Status/StoreOnlyFromGoogle`
   *   Warning for a `gs://` store, else `null`. No value of a variable is in a message.
   * @throws StoreAddressInvalidException when the address names no store.
   */
  checkCredentials(role: StoreRole, address: string): IDiagnostic | null {
    const scheme = parseStoreAddress(address)?.scheme;
    if (scheme === 'gs') {
      return this.buildDiagnostic(
        'Status/StoreOnlyFromGoogle',
        DiagnosticSeverity.warning,
        `The store ${address} opens only on Google's machines, such as Cloud Run, because stainlex has no key for Cloud Storage. Commands that open it, those with --without-admin among them, do not work from a laptop. An S3 or Cloudflare R2 store works from everywhere.`,
      );
    }
    const missingVariable =
      scheme === 's3' ? this.findMissingKeyVariable(s3StoreVariables[role]) : null;
    return missingVariable === null
      ? null
      : this.buildDiagnostic(
          'Status/SecretMissing',
          DiagnosticSeverity.error,
          `${missingVariable} is not set, but the other half of its key pair is. ${partsByRole[role]} is off until both are set, or neither, to use the standard AWS credentials.`,
        );
  }

  /** @returns the variable that is missing when exactly one of a store's key pair is set and the pair is read. */
  private findMissingKeyVariable(storeVariables: IS3StoreVariables): string | null {
    const variables = this.environment.read();
    const isSet = (name: string): boolean => (variables[name] ?? '') !== '';
    if (!storeVariables.isKeyPairReadWithoutEndpoint && !isSet(storeVariables.endpoint)) {
      return null;
    }
    const { accessKeyId, secretAccessKey } = storeVariables;
    if (isSet(accessKeyId) === isSet(secretAccessKey)) {
      return null;
    }
    return isSet(accessKeyId) ? secretAccessKey : accessKeyId;
  }

  private buildDiagnostic(
    code: string,
    severity: DiagnosticSeverity,
    message: string,
  ): IDiagnostic {
    return {
      code,
      severity,
      message,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };
  }
}
