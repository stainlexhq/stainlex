import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

import { toPosixPath } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { IBundledSpec } from '../interfaces/i-bundled-spec.js';
import type { ILoadedRoot } from '../interfaces/i-loaded-root.js';
import type { IParsedSpec } from '../interfaces/i-parsed-spec.js';
import type { ISpecLoadScope } from '../interfaces/i-spec-load-scope.js';
import type { ISpecDocument } from '../interfaces/i-spec-document.js';
import type { ISpecLoadRequest } from '../interfaces/i-spec-load-request.js';
import type { ISpecLoaderParts } from '../interfaces/i-spec-loader-parts.js';
import type { ISpecSourceFile } from '../interfaces/i-spec-source-file.js';

/**
 * Reads a Swagger 2.0, OpenAPI 3.0 or OpenAPI 3.1 spec, with every file its relative `$ref`s reach, into a typed
 * document that remembers which file and line each node came from.
 *
 * @remarks
 * A Swagger 2.0 spec is upgraded to OpenAPI 3.0 in memory, and its locations still point at the
 * Swagger file. A spec it cannot use is a fatal diagnostic at the best known position; a repeated key is an error
 * and loading carries on. Relative file references are bundled in here; internal references are
 * neither followed nor checked: the reference resolver does that, when the SDK model asks.
 */
export class SpecLoaderService {
  /**
   * @param parts - the parser, validator, bundler, position mapper, normaliser and diagnostic
   *   service that loading runs.
   */
  constructor(private readonly parts: ISpecLoaderParts) {}

  /**
   * Loads the root specs and the files they reference, and combines them into one document.
   *
   * @param request - the root specs, in the order the user named them, whether remote
   *   references may be fetched, and the `openapi.transforms` applied to the combined document
   *   before it is validated, so a transform can repair a spec and every later stage sees only the
   *   transformed one (F5). Each URL is fetched at most once per load, for all roots, and
   *   nothing fetched survives into the next load. Locations in diagnostics report each file with `/` separators,
   *   whatever the operating system, so output does not depend on the machine (P3).
   * @param collector - receives every finding.
   * @returns the source files, the bundled data after the transforms, the typed document and the
   *   position index, which also names the transform that wrote a node, or
   *   `null` when the document does not have the shape OpenAPI requires. Each such problem is an
   *   `OAS/NotValid` error in the collector, and the caller stops before building the SDK model
   *   (ruling R28, as config R12). Several roots are one document whose `path` and
   *   `openapiVersion` are the first root's.
   * @throws PipelineStoppedException when a root file is missing or cannot be read (a
   *   directory, no permission), when it or a referenced file is not well-formed YAML or JSON, or
   *   when a root is not Swagger 2.0 or OpenAPI 3.0.x or 3.1.x, or Swagger 2.0 cannot be upgraded.
   * @throws Error when the request names no root, which is a caller fault.
   */
  async load(
    request: ISpecLoadRequest,
    collector: DiagnosticCollector,
  ): Promise<ISpecDocument | null> {
    const [path] = request.specPaths;
    if (path === undefined) {
      throw new Error('the spec loader needs at least one root spec');
    }
    const { bundled: combined, openapiVersion } = await this.loadRoots(request, collector);
    const transformed = this.parts.specTransformService.apply(combined, request, collector);
    const positions = this.parts.originMappedPositionIndexService.build(
      transformed,
      transformed.configOrigins,
    );
    const document = this.parts.specValidationService.validateDocument(
      transformed.data,
      positions,
      collector,
    );
    if (document === null) {
      return null;
    }
    const normalised = this.parts.openApiNormaliserService.normalise(document);
    this.parts.specConstructReportService.reportUnsupportedConstructs(
      normalised,
      positions,
      collector,
    );
    return {
      path,
      sourceFiles: transformed.sourceFiles,
      bundledDocument: transformed.data,
      untransformedDocument: combined.data,
      document: normalised,
      positions,
      openapiVersion,
    };
  }

  /**
   * Loads every root and combines them, before the transforms.
   *
   * @param request - the root specs, and whether remote references may be fetched.
   * @param collector - receives every finding.
   * @returns the one combined document and the first root's version.
   * @throws PipelineStoppedException as {@link load} does.
   */
  private async loadRoots(
    request: ISpecLoadRequest,
    collector: DiagnosticCollector,
  ): Promise<ILoadedRoot> {
    const loadScope: ISpecLoadScope = {
      allowRemoteRefs: request.allowRemoteRefs,
      fetchesByUrl: new Map(),
      readPaths: request.readPaths,
    };
    const roots: ILoadedRoot[] = [];
    for (const rootPath of request.specPaths) {
      roots.push(await this.loadRoot(rootPath, collector, loadScope));
    }
    return {
      bundled: this.parts.specCombinerService.combine(
        roots.map((root) => root.bundled),
        collector,
      ),
      openapiVersion: roots[0]?.openapiVersion ?? '3.0',
    };
  }

  /**
   * Reads, parses, version-checks and bundles one root spec, upgrading it first when it is Swagger 2.0.
   *
   * @param path - the root spec file.
   * @param collector - receives every finding.
   * @param loadScope - the load's remote references (whether they are fetched, and what is) and
   *   the sink for the local files it tries to read.
   * @returns the bundled root and its version.
   * @throws PipelineStoppedException as {@link load} does.
   */
  private async loadRoot(
    path: string,
    collector: DiagnosticCollector,
    loadScope: ISpecLoadScope,
  ): Promise<ILoadedRoot> {
    const file = toPosixPath(path);
    loadScope.readPaths.push(file);
    if (!existsSync(path)) {
      this.parts.specDiagnosticService.raiseFatal(
        collector,
        null,
        `The spec file ${file} does not exist.`,
      );
    }
    const rawBytes = await this.readSpecFile(path, file, collector);
    const parsed = this.parts.specParserService.parse(file, rawBytes, collector);
    const openapiVersion = this.parts.specValidationService.requireSupportedVersion(
      parsed.data,
      parsed.positions,
      collector,
    );
    const source = { path, rawBytes, isRemote: false };
    if (openapiVersion === '2.0') {
      return {
        bundled: await this.loadSwagger2Root(source, parsed, collector, loadScope),
        openapiVersion: '3.0',
      };
    }
    return {
      bundled: await this.parts.specBundlerService.bundle(source, parsed, collector, loadScope),
      openapiVersion,
    };
  }

  /**
   * Upgrades a Swagger 2.0 root, then bundles the upgraded document like any other root, so its
   * relative-file references are followed.
   *
   * @param source - the root file as read.
   * @param parsed - the root parsed.
   * @param collector - receives every finding.
   * @param loadScope - the load's remote references.
   * @returns the bundled root. Its origins are the upgrade's, which map moved nodes back to the
   *   Swagger file, with the bundler's, which map each placed file's nodes to that file.
   * @throws PipelineStoppedException as {@link load} does.
   */
  private async loadSwagger2Root(
    source: ISpecSourceFile,
    parsed: IParsedSpec,
    collector: DiagnosticCollector,
    loadScope: ISpecLoadScope,
  ): Promise<IBundledSpec> {
    const upgraded = await this.parts.swagger2UpgradeService.upgrade(
      this.parts.specBundlerService.adoptWithoutBundling(source, parsed),
      collector,
    );
    const bundled = await this.parts.specBundlerService.bundle(
      source,
      {
        data: upgraded.data,
        positions: this.parts.originMappedPositionIndexService.build(upgraded),
        keyOrder: new Map(),
      },
      collector,
      loadScope,
    );
    return {
      ...bundled,
      origins: [
        ...upgraded.origins,
        ...bundled.origins.filter(({ pointerPrefix }) => pointerPrefix !== ''),
      ],
      positionsByFile: new Map([...bundled.positionsByFile, ...upgraded.positionsByFile]),
    };
  }

  /**
   * Reads the spec's bytes, turning a file-system refusal into the spec's Fatal, because the path
   * is the user's input, not a stainlex fault.
   *
   * @param path - the spec file.
   * @param file - the same path with `/` separators, for the message.
   * @param collector - receives the Fatal.
   * @returns the raw bytes.
   * @throws PipelineStoppedException when the operating system refuses the read.
   */
  private async readSpecFile(
    path: string,
    file: string,
    collector: DiagnosticCollector,
  ): Promise<Uint8Array> {
    try {
      return await readFile(path);
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error)) {
        throw error;
      }
      return this.parts.specDiagnosticService.raiseFatal(
        collector,
        null,
        `The spec file ${file} cannot be read: ${error.message}.`,
      );
    }
  }
}
