import { resolve } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import {
  cliBinaryNameKey,
  fernExportCommand,
  sdkConfigOpenapiTypes,
  sdkConfigTargetLanguages,
} from '../constants/fern-project.constant.js';
import type { IFernFileLocation } from '../interfaces/i-fern-file-location.js';
import type { IFernGeneratorsFile } from '../interfaces/i-fern-generators-file.js';
import type { IFernGeneratorsSpec } from '../interfaces/i-fern-generators-spec.js';
import type { IFernProjectParts } from '../interfaces/i-fern-project-parts.js';
import type { IFernSdkConfigFile } from '../interfaces/i-fern-sdk-config-file.js';
import type { IFernSdkConfigOutput } from '../interfaces/i-fern-sdk-config-output.js';
import type { IFernSdkConfigSpec } from '../interfaces/i-fern-sdk-config-spec.js';
import type { IFernSdkConfigTarget } from '../interfaces/i-fern-sdk-config-target.js';
import type { IFernSpecSource } from '../interfaces/i-fern-spec-source.js';
import type { IFernTarget } from '../interfaces/i-fern-target.js';
import type { FernGeneratorMapperService } from './fern-generator-mapper.service.js';
import { importStandardFixes } from '../constants/import-standard-fixes.constant.js';
import {
  reportMultipleApis,
  reportNoEquivalent,
  reportPartialMappingAt,
  reportSpecNotLocal,
  reportUnsupportedSourceFormat,
} from './import-finding.js';

const generatorsReference =
  'Fern generators.yml reference (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml, retrieved 2026-12-24)';
const sdkConfigReference =
  'Fern sdk-config reference (https://buildwithfern.com/learn/sdks/reference/sdk-config, retrieved 2026-12-24)';
const cliTarget = 'cli';
const cliGeneratorReference =
  'Fern CLI generator quickstart (https://buildwithfern.com/learn/cli-generator/get-started/quickstart, retrieved 2026-12-25)';

/**
 * Maps the content of `generators.yml` or `sdk-config.yml` to specs, targets and reviewers (M19
 * task 1517, from-fern §2).
 *
 * @remarks
 * - Every generator or target becomes a stainlex target when its name is documented; the group
 *   names and generator version pins are reported, not mapped.
 * - A spec that is not a local OpenAPI file, a second spec, a setting with no key and a Rust CLI
 *   are `Import/*` findings, never keys (P1).
 * - Only the keys that exist in the config schema are produced: a TypeScript or Python package
 *   name, a repository, a CLI binary name and the release reviewers.
 */
export class FernProjectMapperService {
  /**
   * @param generatorMapperService - maps the generators of `generators.yml`.
   */
  public constructor(private readonly generatorMapperService: FernGeneratorMapperService) {}

  /**
   * Maps `generators.yml`.
   *
   * @param file - the file as read.
   * @param location - where the file is.
   * @param collector - receives the findings.
   * @returns the specs, targets and reviewers.
   */
  public mapGeneratorsFile(
    file: IFernGeneratorsFile,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): IFernProjectParts {
    const specs = file.specs.flatMap((spec) => this.toGeneratorsSpec(spec, location, collector));
    const generators = file.groups.flatMap((group) => group.generators);
    return {
      specs: this.requireOneSpec(specs, location, collector),
      targets: this.dedupeTargets(
        this.generatorMapperService.mapGenerators(file, location, collector),
        location,
        collector,
      ),
      reviewers: [
        ...new Set([
          ...file.reviewers.users,
          ...generators.flatMap(({ reviewers }) => reviewers.users),
        ]),
      ],
    };
  }

  /**
   * Maps `sdk-config.yml`.
   *
   * @param file - the file as read.
   * @param location - where the file is.
   * @param collector - receives the findings.
   * @returns the specs and targets; the file names no reviewers a stainlex key can hold.
   */
  public mapSdkConfigFile(
    file: IFernSdkConfigFile,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): IFernProjectParts {
    const specs = file.specs.flatMap((spec) => this.toSdkConfigSpec(spec, location, collector));
    const targets = file.targets.flatMap((target) =>
      this.toSdkConfigTarget(target, file, location, collector),
    );
    return {
      specs: this.requireOneSpec(specs, location, collector),
      targets: this.dedupeTargets(targets, location, collector),
      reviewers: [],
    };
  }

  /** One `api.specs[]` entry as a spec source, or none with the finding. */
  private toGeneratorsSpec(
    spec: IFernGeneratorsSpec,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): readonly IFernSpecSource[] {
    if (spec.unsupportedKey !== null) {
      reportUnsupportedSourceFormat(
        collector,
        {
          message: `A \`${spec.unsupportedKey}\` spec is not OpenAPI, and stainlex reads OpenAPI only`,
          fix: `Export the API to OpenAPI (for a Fern Definition: \`${fernExportCommand}\`) and re-run.`,
          reason: generatorsReference,
        },
        { file: location.file, line: null },
      );
      return [];
    }
    if (spec.isOpenapiRemote || spec.openapi === null) {
      reportSpecNotLocal(
        collector,
        {
          message: 'The spec is a `git` source, not a local file',
          fix: importStandardFixes.specNotLocal,
          reason: generatorsReference,
        },
        { file: location.file, line: null },
      );
      return [];
    }
    return [this.toSpecSource(spec.openapi, spec.overrides, spec.overlays, location)];
  }

  /** One `source.specs[]` entry as a spec source, or none with the finding. */
  private toSdkConfigSpec(
    spec: IFernSdkConfigSpec,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): readonly IFernSpecSource[] {
    const isOpenapi = spec.type !== null && sdkConfigOpenapiTypes.includes(spec.type);
    if (!isOpenapi) {
      reportUnsupportedSourceFormat(
        collector,
        {
          message: `A \`${spec.type ?? 'typeless'}\` spec is not OpenAPI, and stainlex reads OpenAPI only`,
          fix: `Export the API to OpenAPI (for a Fern Definition: \`${fernExportCommand}\`) and re-run.`,
          reason: sdkConfigReference,
        },
        { file: location.file, line: null },
      );
      return [];
    }
    if (spec.path === null) {
      reportSpecNotLocal(
        collector,
        {
          message: `The spec is hosted at ${spec.url ?? 'an unnamed url'}`,
          fix: importStandardFixes.specNotLocal,
          reason: sdkConfigReference,
        },
        { file: location.file, line: null },
      );
      return [];
    }
    return [this.toSpecSource(spec.path, spec.overrides, spec.overlays, location)];
  }

  /** A spec and its override and overlay files, resolved against the file's directory. */
  private toSpecSource(
    path: string,
    overrides: readonly string[],
    overlays: readonly string[],
    location: IFernFileLocation,
  ): IFernSpecSource {
    const absolute = (relative: string): string =>
      toPosixPath(resolve(location.directory, relative));
    return {
      path: absolute(path),
      overrides: overrides.map(absolute),
      overlays: overlays.map(absolute),
    };
  }

  /** The first spec; each further one is an Error naming it, since a config holds one spec (F2). */
  private requireOneSpec(
    specs: readonly IFernSpecSource[],
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): readonly IFernSpecSource[] {
    for (const extra of specs.slice(1)) {
      reportMultipleApis(
        collector,
        {
          message: `The file lists more than one spec, and \`${extra.path ?? ''}\` is not imported`,
          fix: importStandardFixes.multipleApis,
          reason: 'Fern combined SDKs (from-fern §2 "Cannot map")',
        },
        { file: location.file, line: null },
      );
    }
    return specs.slice(0, 1);
  }

  /** A language reached twice keeps its first entry; the later ones are reported. */
  private dedupeTargets(
    targets: readonly IFernTarget[],
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): readonly IFernTarget[] {
    const kept: IFernTarget[] = [];
    for (const target of targets) {
      if (kept.some(({ target: name }) => name === target.target)) {
        reportPartialMappingAt(
          collector,
          {
            message: `A second ${target.target} generator is not imported; a config holds one ${target.target} target`,
            fix: importStandardFixes.partialMapping,
            reason: generatorsReference,
          },
          { file: location.file, line: null },
        );
      } else {
        kept.push(target);
      }
    }
    return kept;
  }

  /** Why a target language has no stainlex target; the MCP server is a TypeScript option. */
  private describeUnmappedLanguage(language: string): string {
    const mcpNote =
      language === 'mcp' ? '; the MCP server is targets.typescript.options.mcp_server' : '';
    return `The \`${language}\` target has no stainlex target${mcpNote}`;
  }

  /** One `targets[]` entry as a target, or none with the finding. */
  private toSdkConfigTarget(
    target: IFernSdkConfigTarget,
    file: IFernSdkConfigFile,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): readonly IFernTarget[] {
    this.reportGeneration(target, location, collector);
    if (!sdkConfigTargetLanguages.includes(target.language)) {
      reportNoEquivalent(
        collector,
        {
          message: this.describeUnmappedLanguage(target.language),
          fix: importStandardFixes.noEquivalent,
          reason: sdkConfigReference,
        },
        { file: location.file, line: target.line },
      );
      return [];
    }
    const output = target.output ?? file.output;
    return [
      {
        target: target.language,
        packageName: target.packageName,
        registry: null,
        outputPath: this.toFilesPath(output, location),
        productionRepo: output?.githubRepository ?? null,
        binaryName: this.readBinaryName(target),
      },
    ];
  }

  /** A CLI target's `generation.binaryName`; no other target has one. */
  private readBinaryName(target: IFernSdkConfigTarget): string | null {
    const binaryName = target.generation[cliBinaryNameKey];
    return target.language === cliTarget && typeof binaryName === 'string' && binaryName !== ''
      ? binaryName
      : null;
  }

  /**
   * The findings about a target's `generation` block: its keys have no stainlex key (the CLI's
   * `binaryName` apart), and a CLI target writes a Rust project where stainlex generates Go.
   */
  private reportGeneration(
    target: IFernSdkConfigTarget,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): void {
    const site = { file: location.file, line: target.line };
    const unmapped = Object.keys(target.generation).filter((key) => key !== cliBinaryNameKey);
    if (unmapped.length > 0) {
      reportNoEquivalent(
        collector,
        {
          message: `The ${target.language} target's generation keys ${unmapped.map((key) => `\`${key}\``).join(', ')} have no stainlex key`,
          fix: importStandardFixes.noEquivalent,
          reason: sdkConfigReference,
        },
        site,
      );
    }
    if (target.language === cliTarget) {
      reportNoEquivalent(
        collector,
        {
          message:
            "Fern's CLI generator writes a Rust project; the stainlex CLI target generates Go, so the CLI becomes Go",
          fix: importStandardFixes.noEquivalent,
          reason: cliGeneratorReference,
        },
        site,
      );
    }
  }

  /** Where `delivery: files` writes the SDK on this machine, absolute and POSIX, or `null`. */
  private toFilesPath(
    output: IFernSdkConfigOutput | null,
    location: IFernFileLocation,
  ): string | null {
    return output?.delivery === 'files' && output.path !== null
      ? toPosixPath(resolve(location.directory, output.path))
      : null;
  }
}
