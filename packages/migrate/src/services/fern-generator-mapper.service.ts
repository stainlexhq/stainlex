import { resolve } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import {
  cliTargetName,
  fernGeneratorPrefix,
  fernGeneratorTargets,
  noFernCliSettings,
} from '../constants/fern-project.constant.js';
import type { IFernCliSettings } from '../interfaces/i-fern-cli-settings.js';
import type { IFernFileLocation } from '../interfaces/i-fern-file-location.js';
import type { IFernGeneratorContext } from '../interfaces/i-fern-generator-context.js';
import type { IFernGenerator } from '../interfaces/i-fern-generator.js';
import type { IFernGeneratorOutput } from '../interfaces/i-fern-generator-output.js';
import type { IFernGeneratorsFile } from '../interfaces/i-fern-generators-file.js';
import type { IFernTarget } from '../interfaces/i-fern-target.js';
import type { FernCliTargetMapperService } from './fern-cli-target-mapper.service.js';
import { importStandardFixes } from '../constants/import-standard-fixes.constant.js';
import {
  reportNoEquivalent,
  reportNotImportedAt,
  reportPartialMappingAt,
} from './import-finding.js';

const generatorsReference =
  'Fern generators.yml reference (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml, retrieved 2026-12-24)';
/** The registry whose package name a target's config holds: npm for TypeScript, PyPI for Python. */
const heldRegistries: Readonly<Record<string, string>> = { typescript: 'npm', python: 'pypi' };
/** The output of a generator that names none. */
const noOutput: IFernGeneratorOutput = { location: null, packageName: null, path: null };

/**
 * Maps the generators of `generators.yml` to targets (M19 task 1517, from-fern �2).
 *
 * @remarks
 * Every generator becomes a stainlex target when its name is documented; the group names, the
 * generator version pins, a config key with no stainlex key, a registry with no mapped key and a
 * Rust CLI are findings, never keys (P1).
 */
export class FernGeneratorMapperService {
  /**
   * @param cliTargetMapperService - maps the CLI generator's own settings.
   */
  public constructor(private readonly cliTargetMapperService: FernCliTargetMapperService) {}

  /**
   * Maps every generator of every group.
   *
   * @param file - the file as read.
   * @param location - where the file is.
   * @param collector - receives the findings.
   * @returns one target per generator with a documented name, in file order; a language reached
   *   twice is deduplicated by the caller.
   */
  public mapGenerators(
    file: IFernGeneratorsFile,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): readonly IFernTarget[] {
    const generators = file.groups.flatMap((group) => group.generators);
    this.reportGroups(file, location, collector);
    const teams = [
      ...file.reviewers.teams,
      ...generators.flatMap(({ reviewers }) => reviewers.teams),
    ];
    this.reportTeams(teams, location, collector);
    return generators.flatMap((generator) =>
      this.toGeneratorTarget(generator, location, collector),
    );
  }

  /** Notes the group names: every generator in them becomes a target. */
  private reportGroups(
    file: IFernGeneratorsFile,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): void {
    if (file.groups.length === 0) {
      return;
    }
    const names = file.groups.map(({ name }) => name).join(', ');
    reportNotImportedAt(
      collector,
      {
        message: `The generator groups (${names}) are Fern CLI grouping, so every generator in them becomes a target`,
        fix: importStandardFixes.notImported,
        reason: generatorsReference,
      },
      { file: location.file, line: null },
    );
  }

  /** Warns that reviewer teams are not carried. */
  private reportTeams(
    teams: readonly string[],
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): void {
    if (teams.length > 0) {
      reportPartialMappingAt(
        collector,
        {
          message: `The reviewer teams (${[...new Set(teams)].join(', ')}) are not carried; codeflow.reviewers takes users`,
          fix: importStandardFixes.partialMapping,
          reason: generatorsReference,
        },
        { file: location.file, line: null },
      );
    }
  }

  /** One target per generator, or none (with the finding) when its name has no target. */
  private toGeneratorTarget(
    generator: IFernGenerator,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): readonly IFernTarget[] {
    const baseName = generator.name.startsWith(fernGeneratorPrefix)
      ? generator.name.slice(fernGeneratorPrefix.length)
      : generator.name;
    const target = fernGeneratorTargets[baseName];
    if (target === undefined) {
      reportNoEquivalent(
        collector,
        {
          message: `The generator \`${generator.name}\` has no stainlex target, so no SDK is generated for it`,
          fix: importStandardFixes.noEquivalent,
          reason: generatorsReference,
        },
        { file: location.file, line: generator.line },
      );
      return [];
    }
    const context: IFernGeneratorContext = { generator, target, baseName, location };
    this.reportDetails(context, collector);
    return [this.toTarget(context, this.mapConfig(context, collector))];
  }

  /** The target a generator maps to. */
  private toTarget(
    { generator, target, location }: IFernGeneratorContext,
    cliSettings: IFernCliSettings,
  ): IFernTarget {
    const output = generator.output ?? noOutput;
    const isLocal = output.location === 'local-file-system' && output.path !== null;
    return {
      target,
      packageName: output.packageName,
      registry: output.location,
      outputPath: isLocal ? toPosixPath(resolve(location.directory, output.path ?? '')) : null,
      productionRepo: generator.githubRepository,
      ...cliSettings,
    };
  }

  /** The findings about a generator that are not keys: its version, publishing and mode. */
  private reportDetails(context: IFernGeneratorContext, collector: DiagnosticCollector): void {
    const { generator, location } = context;
    if (generator.version !== null) {
      reportNotImportedAt(
        collector,
        {
          message: `The generator version ${generator.version} pins Fern's \`${context.baseName}\`; stainlex pins its own generator version in the workspace file`,
          fix: importStandardFixes.notImported,
          reason: generatorsReference,
        },
        { file: location.file, line: generator.line },
      );
    }
    this.reportRegistry(context, collector);
    this.reportMode(context, collector);
  }

  /** The CLI's own settings; none for an SDK generator, whose `config` keys are reported. */
  private mapConfig(
    context: IFernGeneratorContext,
    collector: DiagnosticCollector,
  ): IFernCliSettings {
    const { generator, target, location } = context;
    if (target === cliTargetName) {
      const site = { file: location.file, line: generator.line };
      return this.cliTargetMapperService.mapGenerator(generator, site, collector);
    }
    this.reportConfigKeys(context, collector);
    return noFernCliSettings;
  }

  /** Warns about generator `config` keys that have no stainlex key. */
  private reportConfigKeys(context: IFernGeneratorContext, collector: DiagnosticCollector): void {
    const { generator, location } = context;
    const unmappedKeys = Object.keys(generator.config);
    if (unmappedKeys.length > 0) {
      reportNoEquivalent(
        collector,
        {
          message: `The \`${generator.name}\` config keys ${unmappedKeys.map((key) => `\`${key}\``).join(', ')} have no stainlex key`,
          fix: importStandardFixes.noEquivalent,
          reason: generatorsReference,
        },
        { file: location.file, line: generator.line },
      );
    }
  }

  /** Warns about a GitHub mode other than a pull request. */
  private reportMode(context: IFernGeneratorContext, collector: DiagnosticCollector): void {
    const { generator, location } = context;
    const mode = generator.githubMode;
    if (mode !== null && mode !== 'pull-request') {
      reportNoEquivalent(
        collector,
        {
          message: `The GitHub mode \`${mode}\` becomes stainlex's release pull request flow (F38)`,
          fix: importStandardFixes.noEquivalent,
          reason: generatorsReference,
        },
        { file: location.file, line: generator.line },
      );
    }
  }

  /** A registry with no mapped key is reported: only npm for TypeScript and PyPI for Python have one. */
  private reportRegistry(context: IFernGeneratorContext, collector: DiagnosticCollector): void {
    const { generator, target, location } = context;
    const registry = (generator.output ?? noOutput).location;
    if (
      registry === null ||
      registry === 'local-file-system' ||
      heldRegistries[target] === registry
    ) {
      return;
    }
    const aboutPostman = registry === 'postman' ? ' (a Postman collection is stainlex F49)' : '';
    reportNoEquivalent(
      collector,
      {
        message: `Publishing the ${target} SDK to \`${registry}\` is not imported${aboutPostman}; set targets.${target}.publish by hand`,
        fix: importStandardFixes.noEquivalent,
        reason: generatorsReference,
      },
      { file: location.file, line: generator.line },
    );
  }
}
