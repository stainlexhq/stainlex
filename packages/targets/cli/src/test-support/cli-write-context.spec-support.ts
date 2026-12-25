import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import {
  GoNamingService,
  ModulePathService,
  SurfaceSelectionService,
} from '@stainlex/target-go/naming';
import { buildSourceFileHeader } from '@stainlex/writer-kit';

import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';
import { CliCommandTreeService } from '../services/cli-command-tree.service.js';
import { CliModuleIdentityService } from '../services/cli-module-identity.service.js';

/**
 * Builds what a CLI is written from, as the writer does, for the specs of one file's service.
 *
 * @param model - the SDK model.
 * @returns the context, on the Go surface the model selects.
 */
export function buildCliWriteContext(model: ISdkModel): ICliWriteContext {
  const goNamingService = new GoNamingService(new ModelNamingService());
  const namingContext = new SurfaceSelectionService().resolveNamingContext(model);
  return {
    model,
    namingContext,
    tree: new CliCommandTreeService(goNamingService).buildTree(model, namingContext),
    identity: new CliModuleIdentityService(new ModulePathService()).resolveIdentity(
      model,
      new Map(),
    ),
    header: buildSourceFileHeader(model.client.fileHeader, '0.0.0-spec', '//'),
  };
}

/**
 * Gives petstore-v3's CLI a module path: its config names no repository, only the Go SDK's module path,
 * which `CLI/GoModuleUnresolved` refuses (ruling R42).
 *
 * @param model - petstore-v3's SDK model.
 * @returns the model with `go_module_path_override` set.
 */
export function withPetstoreCliModule(model: ISdkModel): ISdkModel {
  if (model.cliTarget === null) {
    throw new Error('petstore-v3 has no targets.cli');
  }
  return {
    ...model,
    cliTarget: { ...model.cliTarget, goModulePathOverride: 'example.com/petstore-cli' },
  };
}
