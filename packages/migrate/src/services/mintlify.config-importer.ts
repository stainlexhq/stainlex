import { existsSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';

import { type IJsonObject, type IWorkspaceFile, toPosixPath } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportDetectRequest } from '../interfaces/i-import-detect-request.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import type { IMintlifyImporterParts } from '../interfaces/i-mintlify-importer-parts.js';
import type { IMintlifyProject } from '../interfaces/i-mintlify-project.js';
import type { IConfigImporter } from '../ports/config-importer.port.js';
import { reportImportFinding, reportNotImported } from './import-finding.js';

/** The config file names, newest first; `mint.json` is the older name. */
const markerFileNames: readonly string[] = ['docs.json', 'mint.json'];
/** The target an import enables when `--target` names none (M19 task 1521; UNCONFIRMED against Mintlify, which implies none). */
const defaultTarget = 'typescript';
const workspaceFilePath = '.stainlex/workspace.json';
const mintlifyReference =
  'https://www.mintlify.com/docs/organize/settings-api (retrieved 2026-12-24)';

/**
 * Imports a Mintlify project: the site's name, its OpenAPI spec and overlays, and its example
 * languages become a thin `stainlex.yml`; navigation, theme and pages stay with the docs track (M19
 * task 1521, design appendix §6.1).
 *
 * @remarks
 * - Mintlify is a docs platform, not an SDK generator, so it names no targets: `--target` gives
 *   them, and with none the plan enables TypeScript and says so in one `Import/Guessed` Note that
 *   names `--target`.
 * - Nothing is deleted or moved: `docs.json` keeps serving the site (design §4.4).
 * - The plan holds only the keys the source maps; laying the F9 bootstrap guess under them is the
 *   shared pipeline's step.
 * - `api.auth` is not a Mintlify `api` setting: its settings reference puts the authentication
 *   method under `api.mdx.auth`, so it is read as docs-only (`mdx`).
 */
export class MintlifyConfigImporter implements IConfigImporter {
  public readonly source = ImportSource.mintlify;

  /** The plan holds only the mapped keys; the pipeline lays the guess under them. */
  public readonly isConfigComplete = false;

  /**
   * @param parts - the reader, the `openapi` section builder and the YAML printer.
   */
  public constructor(private readonly parts: IMintlifyImporterParts) {}

  /**
   * Looks for `docs.json` or `mint.json` with Mintlify's `$schema` or an `api` block.
   *
   * @param request - where to look.
   * @returns the match, or `null` when neither file is a Mintlify config.
   */
  public detect(request: IImportDetectRequest): IImportSourceMatch | null {
    const rootDirectory = resolve(request.startDirectory);
    const markerPath = markerFileNames
      .map((name) => join(rootDirectory, name))
      .find((path) => this.isMintlifyConfig(path));
    if (markerPath === undefined) {
      return null;
    }
    const specPaths = this.parts.mintlifyConfigReaderService
      .read(markerPath)
      .specSources.filter((spec) => !this.isRemote(spec))
      .map((spec) => toPosixPath(resolve(rootDirectory, spec.replace(/^\//, ''))));
    return {
      source: this.source,
      rootDirectory: toPosixPath(rootDirectory),
      markerPaths: [toPosixPath(markerPath)],
      specPaths,
      apiNames: specPaths.length > 1 ? specPaths.map((path) => this.toApiName(path)) : [],
    };
  }

  /**
   * Converts the project.
   *
   * @param match - what `detect` found.
   * @param context - `--api`, `--spec`, `--target` and `--org`.
   * @param collector - receives every `Import/*` finding.
   * @returns the plan; the project's files are left where they are.
   */
  public async plan(
    match: IImportSourceMatch,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): Promise<IImportPlan> {
    const [markerPath = ''] = match.markerPaths;
    const project = this.parts.mintlifyConfigReaderService.read(markerPath);
    const organization = context.org ?? project.name;
    if (organization === null) {
      this.reportFinding(collector, importDiagnosticCodes.missingValue, DiagnosticSeverity.error, [
        `${basename(markerPath)} has no \`name\`, so there is no organization name.`,
        'Pass `--org <name>`.',
      ]);
    }
    const specPath = this.chooseSpec(match, project, context, collector);
    const targets = this.chooseTargets(context, collector);
    this.reportDocsOnly(project, collector);
    const openapi = await this.parts.mintlifyOpenapiSectionService.build(
      match.rootDirectory,
      project,
      specPath,
      collector,
    );
    const config: IJsonObject = {
      ...(organization === null ? {} : { organization: { name: organization } }),
      targets: Object.fromEntries(
        targets.map((target): [string, IJsonObject] => [
          target,
          this.toTargetConfig(target, organization),
        ]),
      ),
      ...(Object.keys(openapi).length === 0 ? {} : { openapi }),
    };
    return {
      configPath: toPosixPath(join(match.rootDirectory, 'stainlex.yml')),
      configText: this.parts.yamlEditService.stringify(config, []),
      workspaceFile:
        specPath === null ? null : this.buildWorkspaceFile(match.rootDirectory, specPath, targets),
      workspaceFilePath:
        specPath === null ? null : toPosixPath(join(match.rootDirectory, workspaceFilePath)),
      fileChanges: [],
      checklist: [
        {
          location: basename(markerPath),
          action:
            'Keep it while Mintlify serves your docs; stainlex never reads it again, and it can be removed once you stop using Mintlify.',
        },
      ],
    };
  }

  /** Whether the file exists and is a Mintlify config: Mintlify's `$schema`, or an `api` block. */
  private isMintlifyConfig(path: string): boolean {
    if (!existsSync(path)) {
      return false;
    }
    const project = this.parts.mintlifyConfigReaderService.read(path);
    return project.declaresMintlifySchema || project.hasApiBlock;
  }

  /** The spec the plan reads: `--spec`, else the one the file names (`--api` picks among several). */
  private chooseSpec(
    match: IImportSourceMatch,
    project: IMintlifyProject,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): string | null {
    const [override] = context.specOverrides;
    if (override !== undefined) {
      return override;
    }
    const picked =
      match.specPaths.length > 1
        ? match.specPaths.filter((path) => this.toApiName(path) === context.apiName)
        : match.specPaths;
    this.reportUnchosenSpecs(match, project, picked.length, collector);
    return picked[0] ?? null;
  }

  /** The findings for a spec that cannot be used: hosted, several with none picked, or none named. */
  private reportUnchosenSpecs(
    match: IImportSourceMatch,
    project: IMintlifyProject,
    pickedCount: number,
    collector: DiagnosticCollector,
  ): void {
    const fileName = basename(match.markerPaths[0] ?? '');
    for (const spec of project.specSources.filter((source) => this.isRemote(source))) {
      this.reportFinding(collector, importDiagnosticCodes.specNotLocal, DiagnosticSeverity.error, [
        `The spec ${spec} is hosted, not in the repository.`,
        'Export the spec into the repository and re-run with `--spec`.',
      ]);
    }
    if (match.specPaths.length > 1 && pickedCount === 0) {
      this.reportFinding(collector, importDiagnosticCodes.multipleApis, DiagnosticSeverity.error, [
        `${fileName} names ${String(match.specPaths.length)} specs (${match.apiNames.join(', ')}).`,
        'Pick one with `--api <name>`, and run once per API in the directory that will hold its config.',
      ]);
    }
    if (project.specSources.length === 0) {
      this.reportFinding(collector, importDiagnosticCodes.missingValue, DiagnosticSeverity.error, [
        `${fileName} names no OpenAPI spec, and stainlex needs one.`,
        'Add `api.openapi` to it, or pass `--spec <file>`.',
      ]);
    }
  }

  /** `--target`, else TypeScript with one Note saying so. */
  private chooseTargets(
    context: IImportContext,
    collector: DiagnosticCollector,
  ): readonly string[] {
    if (context.targets.length > 0) {
      return context.targets;
    }
    this.reportFinding(collector, importDiagnosticCodes.guessed, DiagnosticSeverity.note, [
      `Mintlify names no SDK targets, so the import enables ${defaultTarget}; \`--target <name>\` chooses others.`,
      'Pass `--target <name>` (repeatable) to choose the targets.',
    ]);
    return [defaultTarget];
  }

  /** One Note for the site content and the page-only `api` settings, with the count. */
  private reportDocsOnly(project: IMintlifyProject, collector: DiagnosticCollector): void {
    const keys = [...project.siteKeys, ...project.docsOnlyApiKeys.map((key) => `api.${key}`)];
    if (keys.length > 0) {
      reportNotImported(
        collector,
        `${String(keys.length)} Mintlify settings only change the docs site (${keys.join(', ')}).`,
        'Nothing to do for the SDK; the docs site stays as it is.',
        `${mintlifyReference}; handed to the docs track (F45).`,
      );
    }
  }

  /** `.stainlex/workspace.json`: the spec, the config and one output path per target, relative to the file. */
  private buildWorkspaceFile(
    rootDirectory: string,
    specPath: string,
    targets: readonly string[],
  ): string {
    const fileDirectory = join(rootDirectory, dirname(workspaceFilePath));
    const toFileRelative = (path: string): string => toPosixPath(relative(fileDirectory, path));
    const workspaceFile: IWorkspaceFile = {
      openapi_spec: toFileRelative(specPath),
      stainless_config: toFileRelative(join(rootDirectory, 'stainlex.yml')),
      targets: Object.fromEntries(
        targets.map((target) => [
          target,
          { output_path: toFileRelative(join(rootDirectory, 'sdks', target)) },
        ]),
      ),
    };
    return `${JSON.stringify(workspaceFile, null, 2)}\n`;
  }

  /** A target's settings: TypeScript needs a `package_name`, which the schema requires. */
  private toTargetConfig(target: string, organization: string | null): IJsonObject {
    return target === defaultTarget ? { package_name: this.toPackageName(organization) } : {};
  }

  /** `typescript.package_name`, which the schema requires: the organization name in kebab-case. */
  private toPackageName(organization: string | null): string {
    return (organization ?? 'sdk')
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/^-|-$/g, '');
  }

  /** The file name without its extension, which `--api` names. */
  private toApiName(path: string): string {
    return basename(path, extname(path));
  }

  /** Whether a spec source is a URL. */
  private isRemote(source: string): boolean {
    return /^https?:\/\//.test(source);
  }

  /** Reports a finding from `[message, fix]`, citing Mintlify's settings reference. */
  private reportFinding(
    collector: DiagnosticCollector,
    code: string,
    severity: DiagnosticSeverity,
    [message, fix]: readonly [string, string],
  ): void {
    reportImportFinding(collector, { code, severity, message, fix, reason: mintlifyReference });
  }
}
