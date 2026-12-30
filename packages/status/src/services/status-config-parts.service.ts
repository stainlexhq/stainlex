import type { IJsonObject } from '@stainlex/config';
import { envReferencePattern } from '@stainlex/monitor';

import { statusConfigPartRules } from '../constants/status-config-parts.constant.js';
import type { IStatusConfig } from '../interfaces/i-status-config.js';
import type { IStatusConfigFault } from '../interfaces/i-status-config-fault.js';
import type { IStatusConfigPartRule } from '../interfaces/i-status-config-part-rule.js';
import type { IStatusConfigSource } from '../interfaces/i-status-config-source.js';
import type { IStatusConfigValidators } from '../interfaces/i-status-config-validators.js';
import { readSetting, replaceSetting } from './config-node.function.js';

/**
 * Says which parts of the status page a fault in `status.yml` switches off, and takes them out (F50, design appendix
 * §B, part 3 §16.1): a fault in one part never stops another.
 */
export class StatusConfigPartsService {
  /**
   * @param rightParts - narrows what is left without the wrong parts, and fills in the defaults.
   */
  constructor(private readonly rightParts: IStatusConfigValidators['rightParts']) {}

  /**
   * Lists the parts a fault switches off: the part it is in, every part in a block that is wrong as a whole, and the
   * parts that cannot work without one of those.
   *
   * @param document - the file's root.
   * @param segments - where the fault is.
   * @returns the parts in the order of the file. Empty for a key that belongs to no part, such as a misspelt one.
   */
  listOffParts(document: IJsonObject, segments: readonly string[]): IStatusConfigPartRule[] {
    const hit = statusConfigPartRules.filter(
      (rule) =>
        this.isAtOrUnder(segments, rule.path) ||
        (this.isAtOrUnder(rule.path, segments) &&
          (rule.isRequired || this.isWanted(document, rule))),
    );
    const hitParts = new Set(hit.map(({ part }) => part));
    return statusConfigPartRules.filter(
      (rule) =>
        hitParts.has(rule.part) ||
        (rule.neededPart !== null &&
          hitParts.has(rule.neededPart) &&
          this.isWanted(document, rule)),
    );
  }

  /**
   * Whether the file asks for a part.
   *
   * @param document - the file's root.
   * @param rule - the part.
   * @returns `false` when its setting is not there or is `false`.
   */
  isWanted(document: IJsonObject, rule: IStatusConfigPartRule): boolean {
    const setting = readSetting(document, rule.path);
    return setting !== undefined && setting !== false;
  }

  /**
   * Finds the parts that need a part the file does not have.
   *
   * @param document - the file's root.
   * @returns a `Status/ConfigInvalid` fault for each.
   */
  listUnmetNeeds(document: IJsonObject): IStatusConfigFault[] {
    return statusConfigPartRules.flatMap((rule) => {
      const needed = statusConfigPartRules.find(({ part }) => part === rule.neededPart);
      if (
        needed === undefined ||
        !this.isWanted(document, rule) ||
        this.isWanted(document, needed)
      ) {
        return [];
      }
      const neededKey = needed.path.join('.');
      return [
        {
          code: 'Status/ConfigInvalid',
          segments: rule.path,
          problem: `needs the setting ${neededKey}, which is not in the file`,
          remedy: `Add ${neededKey}, or remove this setting.`,
        },
      ];
    });
  }

  /**
   * Takes every wrong setting out of the file, with the whole of each part it switches off.
   *
   * @param document - the file's root.
   * @param faults - every fault of the file.
   * @returns the rest of the file.
   */
  removeOffParts(document: IJsonObject, faults: readonly IStatusConfigFault[]): IJsonObject {
    return faults
      .flatMap(({ segments }) => [
        segments,
        ...this.listOffParts(document, segments).map(({ path }) => path),
      ])
      .reduce((rest, path) => replaceSetting(rest, path, undefined), document);
  }

  /**
   * Builds the settings the server runs with from the parts that are right, with their secrets and the defaults.
   *
   * @param document - the file's root.
   * @param faults - every fault of the file.
   * @param environment - the environment the references are read from.
   * @returns the settings.
   * @throws Error when the rest of the file still does not fit, which is a fault of stainlex and not of the file.
   */
  buildConfig(
    document: IJsonObject,
    faults: readonly IStatusConfigFault[],
    environment: IStatusConfigSource['environment'],
  ): IStatusConfig {
    const filled = statusConfigPartRules.reduce(
      (rest, rule) => this.fillSecret(rest, rule, environment),
      this.removeOffParts(document, faults),
    );
    const { monitorHistory } = filled;
    const config: unknown =
      typeof monitorHistory === 'string'
        ? { ...filled, monitorHistory: [monitorHistory] }
        : { ...filled };
    if (!this.rightParts(config)) {
      throw new Error('status.yml does not fit its schema after its wrong parts were taken out.');
    }
    const leaveUrl = this.findLeaveUrl(document);
    return config.subscriberUrl === undefined && leaveUrl !== undefined
      ? { ...config, leaveUrl }
      : config;
  }

  /** @returns `subscriberUrl` when it is right by itself, whatever else of the file is not. */
  private findLeaveUrl({ subscriberUrl }: IJsonObject): string | undefined {
    const alone: unknown = subscriberUrl === undefined ? {} : { subscriberUrl };
    return this.rightParts(alone) ? alone.subscriberUrl : undefined;
  }

  /** Puts the value of its variable in place of a part's `{{env.NAME}}`. */
  private fillSecret(
    document: IJsonObject,
    { secretPath }: IStatusConfigPartRule,
    environment: IStatusConfigSource['environment'],
  ): IJsonObject {
    const setting = secretPath === null ? undefined : readSetting(document, secretPath);
    const variable =
      typeof setting === 'string' ? envReferencePattern.exec(setting)?.[1] : undefined;
    return secretPath === null || variable === undefined
      ? document
      : replaceSetting(document, secretPath, environment[variable]);
  }

  /** Whether a place in the file is the given one or is in it. */
  private isAtOrUnder(segments: readonly string[], path: readonly string[]): boolean {
    return path.every((key, index) => segments[index] === key);
  }
}
