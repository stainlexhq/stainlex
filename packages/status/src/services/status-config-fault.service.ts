import { type IJsonObject, isJsonObject, isJsonValue } from '@stainlex/config';
import { envReferencePattern } from '@stainlex/monitor';
import type { IParsedYaml } from '@stainlex/source-positions';
import type { ErrorObject } from 'ajv';

import { statusConfigPartRules } from '../constants/status-config-parts.constant.js';
import type { IStatusConfigFault } from '../interfaces/i-status-config-fault.js';
import type { IStatusConfigSource } from '../interfaces/i-status-config-source.js';
import type { IStatusConfigValidators } from '../interfaces/i-status-config-validators.js';
import { readSetting } from './config-node.function.js';
import { isStoreInside } from './store-address.function.js';

const configInvalid = 'Status/ConfigInvalid';
const hostsNotSeparate = 'Status/HostsNotSeparate';

/** Finds everything that is wrong in a parsed `status.yml` (F50, design appendix §B). */
export class StatusConfigFaultService {
  /**
   * @param validators - the compiled schemas of the file.
   */
  constructor(private readonly validators: IStatusConfigValidators) {}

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
   * Finds what must be apart and is not: the admin on the page's host, and a private store in the public one.
   *
   * @param document - the file with its wrong parts taken out.
   * @param directory - the absolute folder that a store such as `./page` is in.
   * @returns the `Status/HostsNotSeparate` faults, at the setting that is switched off: never the page's own.
   */
  listSeparationFaults(document: IJsonObject, directory: string): IStatusConfigFault[] {
    const { publicUrl, adminUrl, publishTo, backupTo, monitorHistory } = document;
    const faults: IStatusConfigFault[] = [];
    if (
      typeof publicUrl === 'string' &&
      typeof adminUrl === 'string' &&
      this.toHost(publicUrl) === this.toHost(adminUrl)
    ) {
      faults.push({
        code: hostsNotSeparate,
        segments: ['adminUrl'],
        problem: 'has the same host as publicUrl',
        remedy: 'Give the admin another host, better on another domain.',
      });
    }
    const isPublic = (store: unknown): boolean =>
      typeof publishTo === 'string' &&
      typeof store === 'string' &&
      isStoreInside(store, publishTo, directory);
    if (isPublic(backupTo)) {
      faults.push(this.toPublicStoreFault('backupTo', 'the backups hold subscriber addresses'));
    }
    if ([monitorHistory].flat().some(isPublic)) {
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
      return {
        code: configInvalid,
        segments: [...segments, missingKey],
        problem: 'is missing',
        remedy: 'Add it.',
      };
    }
    const expected: unknown = error.parentSchema?.description;
    return {
      code: configInvalid,
      segments,
      problem:
        error.keyword === 'pattern' ? 'has the wrong form' : (error.message ?? 'is not valid'),
      remedy:
        typeof expected === 'string'
          ? `Write ${expected}.`
          : 'Compare it with `stainlex status schema`.',
    };
  }
}
