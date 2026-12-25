import type { ISdkModel } from '@stainlex/sdk-model';
import type { SurfaceSelectionService } from '@stainlex/target-go/naming';
import { buildSourceFileHeader, type IDependencyRelease } from '@stainlex/writer-kit';

import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';
import type { CliCommandTreeService } from './cli-command-tree.service.js';
import type { CliModuleIdentityService } from './cli-module-identity.service.js';

/** The comment marker of a Go file, which the generated-file header is written behind. */
const goCommentMarker = '//';

/** Resolves what every file of a CLI is written from (F30, M10 task 816; design §4.2). */
export class CliWriteContextService {
  /**
   * @param cliCommandTreeService - builds the commands.
   * @param cliModuleIdentityService - resolves the CLI's Go module and the SDK's.
   * @param surfaceSelectionService - selects the Go surface the SDK is written with.
   */
  constructor(
    private readonly cliCommandTreeService: CliCommandTreeService,
    private readonly cliModuleIdentityService: CliModuleIdentityService,
    private readonly surfaceSelectionService: SurfaceSelectionService,
  ) {}

  /**
   * Resolves the context.
   *
   * @param model - the SDK model.
   * @param generatorVersion - the stainlex version, for each file's header.
   * @param dependencyReleases - what the Go SDK has released: empty in `build` (ruling R35).
   * @returns the context.
   * @throws UnwritableSdkModelException, as an internal guard, for what `CliShapeFinder` reports first.
   */
  buildContext(
    model: ISdkModel,
    generatorVersion: string,
    dependencyReleases: ReadonlyMap<string, IDependencyRelease> = new Map(),
  ): ICliWriteContext {
    const namingContext = this.surfaceSelectionService.resolveNamingContext(model);
    return {
      model,
      namingContext,
      tree: this.cliCommandTreeService.buildTree(model, namingContext),
      identity: this.cliModuleIdentityService.resolveIdentity(model, dependencyReleases),
      header: buildSourceFileHeader(model.client.fileHeader, generatorVersion, goCommentMarker),
    };
  }
}
