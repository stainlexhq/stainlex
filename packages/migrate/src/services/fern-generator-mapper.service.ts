import { resolve } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import { fernGeneratorPrefix, fernGeneratorTargets } from '../constants/fern-project.constant.js';
import type { IFernFileLocation } from '../interfaces/i-fern-file-location.js';
import type { IFernGeneratorContext } from '../interfaces/i-fern-generator-context.js';
import type { IFernGenerator } from '../interfaces/i-fern-generator.js';
import type { IFernGeneratorOutput } from '../interfaces/i-fern-generator-output.js';
import type { IFernGeneratorsFile } from '../interfaces/i-fern-generators-file.js';
import type { IFernTarget } from '../interfaces/i-fern-target.js';
import type { IImportFindingRequest } from '../interfaces/i-import-finding-request.js';
import type { ImportFindingService } from './import-finding.service.js';

const generatorsReference =
  'Fern generators.yml reference (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml, retrieved 2026-12-24)';
const cliGeneratorReference =
  'Fern CLI generator quickstart (https://buildwithfern.com/learn/cli-generator/get-started/quickstart, retrieved 2026-12-25)';
const cliTarget = 'cli';
const cliBinaryNameKey = 'binaryName';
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
  public constructor(private readonly findingService: ImportFindingService) {}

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

  private request(
    message: string,
    location: IFernFileLocation,
    line: number | null,
    source: string,
  ): IImportFindingRequest {
    return { message, file: location.file, line, specPointer: null, source, fix: null };
  }

  private reportGroups(
    file: IFernGeneratorsFile,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): void {
    if (file.groups.length === 0) {
      return;
    }
    const names = file.groups.map(({ name }) => name).join(', ');
    this.findingService.notImported(
      this.request(
        `The generator groups (${names}) are Fern CLI grouping, so every generator in them becomes a target`,
        location,
        null,
        generatorsReference,
      ),
      collector,
    );
  }

  private reportTeams(
    teams: readonly string[],
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): void {
    if (teams.length > 0) {
      this.findingService.partialMapping(
        this.request(
          `The reviewer teams (${[...new Set(teams)].join(', ')}) are not carried; codeflow.reviewers takes users`,
          location,
          null,
          generatorsReference,
        ),
        collector,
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
      this.findingService.noEquivalent(
        this.request(
          `The generator \`${generator.name}\` has no stainlex target, so no SDK is generated for it`,
          location,
          generator.line,
          generatorsReference,
        ),
        collector,
      );
      return [];
    }
    const context: IFernGeneratorContext = { generator, target, baseName, location };
    this.reportDetails(context, collector);
    return [this.toTarget(context)];
  }

  private toTarget({ generator, target, location }: IFernGeneratorContext): IFernTarget {
    const output = generator.output ?? noOutput;
    const isLocal = output.location === 'local-file-system' && output.path !== null;
    return {
      target,
      packageName: output.packageName,
      registry: output.location,
      outputPath: isLocal ? toPosixPath(resolve(location.directory, output.path ?? '')) : null,
      productionRepo: generator.githubRepository,
      binaryName: target === cliTarget ? this.readBinaryName(generator.config) : null,
    };
  }

  private readBinaryName(config: IFernGenerator['config']): string | null {
    const binaryName = config[cliBinaryNameKey];
    return typeof binaryName === 'string' && binaryName !== '' ? binaryName : null;
  }

  /** The findings about a generator that are not keys: its version, config, publishing and mode. */
  private reportDetails(context: IFernGeneratorContext, collector: DiagnosticCollector): void {
    const { generator, target, location } = context;
    if (generator.version !== null) {
      this.findingService.notImported(
        this.request(
          `The generator version ${generator.version} pins Fern's \`${context.baseName}\`; stainlex pins its own generator version in the workspace file`,
          location,
          generator.line,
          generatorsReference,
        ),
        collector,
      );
    }
    this.reportConfigKeys(context, collector);
    if (target === cliTarget) {
      this.reportRustCli(location, generator.line, cliGeneratorReference, collector);
    }
    this.reportRegistry(context, collector);
    this.reportMode(context, collector);
  }

  private reportConfigKeys(context: IFernGeneratorContext, collector: DiagnosticCollector): void {
    const { generator, location } = context;
    const unmappedKeys = Object.keys(generator.config).filter((key) => key !== cliBinaryNameKey);
    if (unmappedKeys.length > 0) {
      this.findingService.noEquivalent(
        this.request(
          `The \`${generator.name}\` config keys ${unmappedKeys.map((key) => `\`${key}\``).join(', ')} have no stainlex key`,
          location,
          generator.line,
          generatorsReference,
        ),
        collector,
      );
    }
  }

  private reportMode(context: IFernGeneratorContext, collector: DiagnosticCollector): void {
    const { generator, location } = context;
    const mode = generator.githubMode;
    if (mode !== null && mode !== 'pull-request') {
      this.findingService.noEquivalent(
        this.request(
          `The GitHub mode \`${mode}\` becomes stainlex's release pull request flow (F38)`,
          location,
          generator.line,
          generatorsReference,
        ),
        collector,
      );
    }
  }

  /** The CLI generator writes a Rust project; the stainlex CLI target is a Go program (M10). */
  public reportRustCli(
    location: IFernFileLocation,
    line: number,
    source: string,
    collector: DiagnosticCollector,
  ): void {
    this.findingService.noEquivalent(
      this.request(
        "Fern's CLI generator writes a Rust project; the stainlex CLI target generates Go, so the CLI becomes Go",
        location,
        line,
        source,
      ),
      collector,
    );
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
    this.findingService.noEquivalent(
      this.request(
        `Publishing the ${target} SDK to \`${registry}\` is not imported${aboutPostman}; set targets.${target}.publish by hand`,
        location,
        generator.line,
        generatorsReference,
      ),
      collector,
    );
  }
}
