import { type IJsonObject, isJsonObject, isJsonValue } from '@stainlex/config';
import { envReferencePattern } from '@stainlex/monitor';
import type { IParsedYaml } from '@stainlex/source-positions';
import type { ErrorObject } from 'ajv';

import { statusConfigPartRules } from '../constants/status-config-parts.constant.js';
import { thisMachineHosts } from '../constants/this-machine-hosts.constant.js';
import type { IStatusConfigFault } from '../interfaces/i-status-config-fault.js';
import type { IStatusConfigSource } from '../interfaces/i-status-config-source.js';
import type { IStatusConfigValidators } from '../interfaces/i-status-config-validators.js';
import type { IStoreEndpointVariables } from '../interfaces/i-store-endpoint-variables.js';
import { storeAddressPattern } from '../schemas/status-config.schema.js';
import { readSetting } from './config-node.function.js';
import { isStoreInside } from './store-address.function.js';

const configInvalid = 'Status/ConfigInvalid';
const hostsNotSeparate = 'Status/HostsNotSeparate';

/** The setting without which Google lets in anyone with an account (design part 2 §9.2). */
const googleDomainKey = 'signIn.google.domain';

/** A bucket's name with an optional folder after it: what is written when `s3://` or `./` is forgotten. */
const bareStoreNamePattern = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9](?:\/[a-z0-9._/-]*)?$/;

/** Finds everything that is wrong in a parsed `status.yml` (F50, design appendix §B). */
export class StatusConfigFaultService {
  /**
   * @param validators - the compiled schemas of the file.
   * @param storeEndpointVariables - the variable of each store's S3 endpoint.
   */
  constructor(
    private readonly validators: IStatusConfigValidators,
    private readonly storeEndpointVariables: IStoreEndpointVariables,
  ) {}

  /**
   * Finds what the file's form has wrong: a key written twice, an unknown or missing one, a value of another form.
   *
   * @param positions - the parsed file.
   * @returns the `Status/ConfigInvalid` faults, none of which repeats a value of the file.
   */
  listFormFaults(positions: IParsedYaml): IStatusConfigFault[] {
    const repeated = positions.duplicateKeys.map(({ segments }) => ({
      code: configInvalid,
      segments,
      problem: 'is written twice',
      remedy: 'Keep one of them.',
    }));
    const { wholeFile } = this.validators;
    const errors = wholeFile(positions.data) ? [] : (wholeFile.errors ?? []);
    return [...repeated, ...errors.map((error) => this.toFault(error))];
  }

  /**
   * Finds the secrets that are written out, and those whose variable is not set.
   *
   * @param document - the file's root.
   * @param environment - the environment the references are read from.
   * @returns a `Status/LiteralSecret` or `Status/SecretMissing` fault for each, which names the variable and never the
   *   value. An empty variable counts as not set, as an unfilled line of `.env` gives it.
   */
  listSecretFaults(
    document: IJsonObject,
    environment: IStatusConfigSource['environment'],
  ): IStatusConfigFault[] {
    return statusConfigPartRules.flatMap(({ secretPath }) => {
      const setting = secretPath === null ? undefined : readSetting(document, secretPath);
      return secretPath === null || typeof setting !== 'string' || setting === ''
        ? []
        : this.listFaultsOfSecret(secretPath, setting, environment);
    });
  }

  /**
   * Finds what must be apart and is not: the admin on the page's host, sign-up on the host of either, and a private store in
   * the public one.
   *
   * @param document - the file with its wrong parts taken out.
   * @param source - the folder that a store such as `./page` is in, and the environment that names each store's provider.
   * @returns the `Status/HostsNotSeparate` faults, at the setting that is switched off: never the page's own.
   */
  listSeparationFaults(document: IJsonObject, source: IStatusConfigSource): IStatusConfigFault[] {
    const { page, backup, monitorHistory } = this.storeEndpointVariables;
    const isPublic = (address: unknown, endpointVariable: string): boolean =>
      typeof document.publishTo === 'string' &&
      typeof address === 'string' &&
      isStoreInside(
        { address, endpoint: source.environment[endpointVariable] },
        { address: document.publishTo, endpoint: source.environment[page] },
        source.directory,
      );
    const faults = [
      ...this.listSharedHostFaults(document),
      ...this.listSharedSignUpFaults(document),
    ];
    if (isPublic(document.backupTo, backup)) {
      faults.push(this.toPublicStoreFault('backupTo', 'the backups hold subscriber addresses'));
    }
    if ([document.monitorHistory].flat().some((address) => isPublic(address, monitorHistory))) {
      faults.push(this.toPublicStoreFault('monitorHistory', 'it names your checks and hosts'));
    }
    return faults;
  }

  /**
   * Gives the root of a parsed file.
   *
   * @param data - the parsed file.
   * @returns its settings; none when the file is not a mapping, which is a fault of its form.
   */
  toDocument(data: unknown): IJsonObject {
    return isJsonValue(data) && isJsonObject(data) ? data : {};
  }

  /** What is wrong with one secret as it is written: nothing, or one fault. */
  private listFaultsOfSecret(
    segments: readonly string[],
    setting: string,
    environment: IStatusConfigSource['environment'],
  ): IStatusConfigFault[] {
    const variable = envReferencePattern.exec(setting)?.[1];
    if (variable === undefined) {
      return [
        {
          code: 'Status/LiteralSecret',
          segments,
          problem: 'is not exactly {{env.NAME}}, so the file would hold a secret',
          remedy: 'Move the value to an environment variable and write "{{env.NAME}}".',
        },
      ];
    }
    if ((environment[variable] ?? '') !== '') {
      return [];
    }
    return [
      {
        code: 'Status/SecretMissing',
        segments,
        problem: `reads the environment variable ${variable}, which is not set`,
        remedy: `Set ${variable}, or remove the setting.`,
      },
    ];
  }

  /** The admin on the page's host. This machine is no fault, since a first try has both on it. */
  private listSharedHostFaults({ publicUrl, adminUrl }: IJsonObject): IStatusConfigFault[] {
    if (!this.isSameHost(publicUrl, adminUrl)) {
      return [];
    }
    return [
      {
        code: hostsNotSeparate,
        segments: ['adminUrl'],
        problem: 'has the same host as publicUrl',
        remedy: 'Give the admin another host, better on another domain.',
      },
    ];
  }

  /** Sign-up on the host of the page, which is a CDN's, or of the admin, which then could not stay behind a VPN. */
  private listSharedSignUpFaults(document: IJsonObject): IStatusConfigFault[] {
    const sharedWith = ['publicUrl', 'adminUrl'].filter((key) =>
      this.isSameHost(document[key], document.subscriberUrl),
    );
    return sharedWith.length === 0
      ? []
      : [
          {
            code: hostsNotSeparate,
            segments: ['subscriberUrl'],
            problem: `has the same host as ${sharedWith.join(' and ')}`,
            remedy: 'Give it a host of its own.',
          },
        ];
  }

  /** Whether two settings are addresses of one host that is not this machine. */
  private isSameHost(first: unknown, second: unknown): boolean {
    if (typeof first !== 'string' || typeof second !== 'string') {
      return false;
    }
    const host = this.toHost(first);
    return host === this.toHost(second) && !thisMachineHosts.has(host);
  }

  /** A private store that readers could open. */
  private toPublicStoreFault(key: string, reason: string): IStatusConfigFault {
    return {
      code: hostsNotSeparate,
      segments: [key],
      problem: `is inside the public store, publishTo, where anyone can read it, and ${reason}`,
      remedy: 'Use another bucket or folder, with a key of its own.',
    };
  }

  /** The host of a checked address, with no port, since a browser sends one host's cookies to all its ports. */
  private toHost(address: string): string {
    return new URL(address).hostname.replace(/\.$/, '');
  }

  /** What one schema error means to the person who wrote the file. */
  private toFault(error: ErrorObject): IStatusConfigFault {
    const segments = error.instancePath
      .split('/')
      .slice(1)
      .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));
    const unknownKey: unknown = error.params.additionalProperty;
    if (typeof unknownKey === 'string') {
      return {
        code: configInvalid,
        segments: [...segments, unknownKey],
        problem: 'is not a setting of status.yml',
        remedy: 'Correct the name, or remove it.',
      };
    }
    const missingKey: unknown = error.params.missingProperty;
    if (typeof missingKey === 'string') {
      return this.toMissingFault([...segments, missingKey]);
    }
    return {
      code: configInvalid,
      segments,
      problem:
        error.keyword === 'pattern' ? 'has the wrong form' : (error.message ?? 'is not valid'),
      remedy: this.toRemedy(error),
    };
  }

  /** A setting that must be there. */
  private toMissingFault(segments: readonly string[]): IStatusConfigFault {
    return segments.join('.') === googleDomainKey
      ? {
          code: 'Status/SignInMethodInvalid',
          segments,
          problem: 'is missing, so anyone with a Google account could sign in',
          remedy: 'Add the one Workspace domain whose people may sign in.',
        }
      : { code: configInvalid, segments, problem: 'is missing', remedy: 'Add it.' };
  }

  /** What to write in place of a value of the wrong form. A bare store name is repeated, since it can hold no key. */
  private toRemedy({ schema, data, parentSchema }: ErrorObject): string {
    const value: unknown = data;
    if (
      schema === storeAddressPattern &&
      typeof value === 'string' &&
      bareStoreNamePattern.test(value)
    ) {
      return `Write ./${value} for a folder, or s3://${value} for a bucket.`;
    }
    const expected: unknown = parentSchema?.description;
    return typeof expected === 'string'
      ? `Write ${expected}.`
      : 'Compare it with `stainlex status schema`.';
  }
}
