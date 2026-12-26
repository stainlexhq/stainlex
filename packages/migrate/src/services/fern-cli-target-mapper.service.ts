import { type IJsonObject, isJsonObject } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import { cliBinaryNameKey, cliDistributionKey } from '../constants/fern-project.constant.js';
import { importStandardFixes } from '../constants/import-standard-fixes.constant.js';
import type { IFernCliSettings } from '../interfaces/i-fern-cli-settings.js';
import type { IFernCliSource } from '../interfaces/i-fern-cli-source.js';
import type { IFernGenerator } from '../interfaces/i-fern-generator.js';
import type { IFernSdkConfigOutput } from '../interfaces/i-fern-sdk-config-output.js';
import type { IFernSdkConfigTarget } from '../interfaces/i-fern-sdk-config-target.js';
import type { IImportFindingSite } from '../interfaces/i-import-finding-site.js';
import { reportNoEquivalent, reportNotImportedAt } from './import-finding.js';

const cliConfigurationReference =
  'Fern CLI generator configuration (https://buildwithfern.com/learn/cli-generator/get-started/configuration, retrieved 2026-12-26)';
const homebrewKey = 'homebrew';
const homebrewTapKey = 'tap';
const packageNameKey = 'packageName';

/**
 * Maps the settings of Fern's CLI generator (M10 task 829), from either Fern config file.
 *
 * @remarks
 * - `binaryName` is `targets.cli.binary_name`, and the Homebrew `tap` is
 *   `targets.cli.publish.homebrew.tap_repo`.
 * - Every other setting is named in one finding, so none is dropped in silence.
 * - Fern writes a Rust project and stainlex a Go one, which is always reported.
 */
export class FernCliTargetMapperService {
  /**
   * Maps a `fern-cli-generator` entry of `generators.yml`, whose `config` holds the settings.
   *
   * @param generator - the entry.
   * @param site - where the entry is, for the findings.
   * @param collector - receives the findings.
   * @returns the settings that have a stainlex key.
   */
  public mapGenerator(
    generator: IFernGenerator,
    site: IImportFindingSite,
    collector: DiagnosticCollector,
  ): IFernCliSettings {
    return this.mapSource(
      {
        description: `The generator \`${generator.name}\``,
        options: generator.config,
        optionsKey: 'config',
        distribution: this.objectAt(generator.config, cliDistributionKey),
        distributionKey: `config.${cliDistributionKey}`,
        otherKeys: [],
      },
      site,
      collector,
    );
  }

  /**
   * Maps a `language: cli` target of `sdk-config.yml`.
   *
   * @param target - the target.
   * @param output - the output that applies to it, its own or the file's.
   * @param site - where the target is, for the findings.
   * @param collector - receives the findings.
   * @returns the settings that have a stainlex key.
   */
  public mapSdkConfigTarget(
    target: IFernSdkConfigTarget,
    output: IFernSdkConfigOutput | null,
    site: IImportFindingSite,
    collector: DiagnosticCollector,
  ): IFernCliSettings {
    if (target.generatorVersion !== null) {
      reportNotImportedAt(
        collector,
        {
          message: `The generator version ${target.generatorVersion} pins Fern's CLI generator; stainlex pins its own generator version in the workspace file`,
          fix: importStandardFixes.notImported,
          reason: cliConfigurationReference,
        },
        site,
      );
    }
    return this.mapSource(
      {
        description: 'The cli target',
        options: target.generation,
        optionsKey: 'generation',
        distribution: output?.distribution ?? {},
        distributionKey: `output.${cliDistributionKey}`,
        otherKeys: Object.keys(target.package)
          .filter((key) => key !== packageNameKey)
          .map((key) => `package.${key}`),
      },
      site,
      collector,
    );
  }

  /** Reads the two mapped settings, and reports the others and the change of language. */
  private mapSource(
    source: IFernCliSource,
    site: IImportFindingSite,
    collector: DiagnosticCollector,
  ): IFernCliSettings {
    const unmappedKeys = this.listUnmappedKeys(source);
    if (unmappedKeys.length > 0) {
      reportNoEquivalent(
        collector,
        {
          message: `${source.description} sets ${unmappedKeys.map((key) => `\`${key}\``).join(', ')}, which the import does not carry over`,
          fix: importStandardFixes.noEquivalent,
          reason: cliConfigurationReference,
        },
        site,
      );
    }
    reportNoEquivalent(
      collector,
      {
        message:
          "Fern's CLI generator writes a Rust project; the stainlex CLI target generates Go, so the CLI becomes Go",
        fix: 'Command and flag names can change too. Compare `--help` of both programs before you replace one.',
        reason: cliConfigurationReference,
      },
      site,
    );
    return {
      binaryName: this.textAt(source.options, cliBinaryNameKey),
      homebrewTap: this.textAt(this.objectAt(source.distribution, homebrewKey), homebrewTapKey),
    };
  }

  /** The key paths of every setting but the two mapped ones, in file order. */
  private listUnmappedKeys(source: IFernCliSource): readonly string[] {
    const optionKeys = Object.keys(source.options)
      .filter((key) => key !== cliBinaryNameKey && key !== cliDistributionKey)
      .map((key) => `${source.optionsKey}.${key}`);
    const homebrewKeys = Object.keys(this.objectAt(source.distribution, homebrewKey))
      .filter((key) => key !== homebrewTapKey)
      .map((key) => `${source.distributionKey}.${homebrewKey}.${key}`);
    const channelKeys = Object.keys(source.distribution)
      .filter((key) => key !== homebrewKey)
      .map((key) => `${source.distributionKey}.${key}`);
    return [...optionKeys, ...source.otherKeys, ...homebrewKeys, ...channelKeys];
  }

  /** The object at a key; empty when the key holds none. */
  private objectAt(object: IJsonObject, key: string): IJsonObject {
    const value = object[key];
    return value !== undefined && isJsonObject(value) ? value : {};
  }

  /** The text at a key, or `null` when the key holds none. */
  private textAt(object: IJsonObject, key: string): string | null {
    const value = object[key];
    return typeof value === 'string' && value !== '' ? value : null;
  }
}
