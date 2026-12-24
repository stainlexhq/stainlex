import { resolve } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import {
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
import type { IImportFindingRequest } from '../interfaces/i-import-finding-request.js';
import type { FernGeneratorMapperService } from './fern-generator-mapper.service.js';
import type { ImportFindingService } from './import-finding.service.js';

const generatorsReference =
  'Fern generators.yml reference (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml, retrieved 2026-12-24)';
const sdkConfigReference =
  'Fern sdk-config reference (https://buildwithfern.com/learn/sdks/reference/sdk-config, retrieved 2026-12-24)';
const cliTarget = 'cli';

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
  public constructor(
    private readonly findingService: ImportFindingService,
    private readonly generatorMapperService: FernGeneratorMapperService,
  ) {}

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

  private request(
    message: string,
    location: IFernFileLocation,
    line: number | null,
    source: string,
  ): IImportFindingRequest {
    return { message, file: location.file, line, specPointer: null, source, fix: null };
  }

  private toGeneratorsSpec(
    spec: IFernGeneratorsSpec,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): readonly IFernSpecSource[] {
    if (spec.unsupportedKey !== null) {
      this.findingService.unsupportedSourceFormat(
        {
          ...this.request(
            `A \`${spec.unsupportedKey}\` spec is not OpenAPI, and stainlex reads OpenAPI only`,
            location,
            null,
            generatorsReference,
          ),
          fix: `Export the API to OpenAPI (for a Fern Definition: \`${fernExportCommand}\`) and re-run.`,
        },
        collector,
      );
      return [];
    }
    if (spec.isOpenapiRemote || spec.openapi === null) {
      this.findingService.specNotLocal(
        this.request(
          'The spec is a `git` source, not a local file',
          location,
          null,
          generatorsReference,
        ),
        collector,
      );
      return [];
    }
    return [this.toSpecSource(spec.openapi, spec.overrides, spec.overlays, location)];
  }

  private toSdkConfigSpec(
    spec: IFernSdkConfigSpec,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): readonly IFernSpecSource[] {
    const isOpenapi = spec.type !== null && sdkConfigOpenapiTypes.includes(spec.type);
    if (!isOpenapi) {
      this.findingService.unsupportedSourceFormat(
        {
          ...this.request(
            `A \`${spec.type ?? 'typeless'}\` spec is not OpenAPI, and stainlex reads OpenAPI only`,
            location,
            null,
            sdkConfigReference,
          ),
          fix: `Export the API to OpenAPI (for a Fern Definition: \`${fernExportCommand}\`) and re-run.`,
        },
        collector,
      );
      return [];
    }
    if (spec.path === null) {
      this.findingService.specNotLocal(
        this.request(
          `The spec is hosted at ${spec.url ?? 'an unnamed url'}`,
          location,
          null,
          sdkConfigReference,
        ),
        collector,
      );
      return [];
    }
    return [this.toSpecSource(spec.path, spec.overrides, spec.overlays, location)];
  }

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
      this.findingService.multipleApis(
        this.request(
          `The file lists more than one spec, and \`${extra.path ?? ''}\` is not imported`,
          location,
          null,
          'Fern combined SDKs (from-fern §2 "Cannot map")',
        ),
        collector,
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
        this.findingService.partialMapping(
          this.request(
            `A second ${target.target} generator is not imported; a config holds one ${target.target} target`,
            location,
            null,
            generatorsReference,
          ),
          collector,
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
      language === 'mcp'
        ? '; the MCP server is targets.typescript.options.mcp_server, and its tool settings (`mergedTools`, `customTools`) have no stainlex key'
        : '';
    return `The \`${language}\` target has no stainlex target${mcpNote}`;
  }

  private toSdkConfigTarget(
    target: IFernSdkConfigTarget,
    file: IFernSdkConfigFile,
    location: IFernFileLocation,
    collector: DiagnosticCollector,
  ): readonly IFernTarget[] {
    if (!sdkConfigTargetLanguages.includes(target.language)) {
      this.findingService.noEquivalent(
        this.request(
          this.describeUnmappedLanguage(target.language),
          location,
          target.line,
          sdkConfigReference,
        ),
        collector,
      );
      return [];
    }
    if (target.language === cliTarget) {
      this.generatorMapperService.reportRustCli(
        location,
        target.line,
        sdkConfigReference,
        collector,
      );
    }
    const output = target.output ?? file.output;
    return [
      {
        target: target.language,
        packageName: target.packageName,
        registry: null,
        outputPath: this.toFilesPath(output, location),
        productionRepo: output?.githubRepository ?? null,
        binaryName: null,
      },
    ];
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
