import type { IOutputFile } from '@stainlex/writer-kit';

import {
  goModuleRequirements,
  goModuleSums,
} from '../constants/go-module-requirements.constant.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { GoScriptsService } from './go-scripts.service.js';

/**
 * Writes the Go repository's package files (F23, M5b task 466): `go.mod` (task 443), `go.sum`
 * (M18 task 1304), then the scripts and the CI file (`GoScriptsService`).
 *
 * @remarks
 * `go.sum` is a constant (`goModuleSums`), the lines the pinned SDKs commit for the same requirements,
 * so `go build` works with no network and no `go mod tidy` (M18 design §3.5, H-21); `scripts/bootstrap`
 * still runs `go mod tidy -e`, as every pinned SDK's bootstrap does (`O scripts/bootstrap:24@f279718`).
 */
export class GoPackageFilesService {
  /**
   * @param goScriptsService - writes the scripts and the CI file.
   */
  constructor(private readonly goScriptsService: GoScriptsService) {}

  /**
   * Writes `go.mod` and `go.sum`, then the scripts and the CI file.
   *
   * @param context - the SDK.
   * @returns the files.
   */
  listFiles(context: IGoSdkContext): IOutputFile[] {
    return [
      this.buildGoModFile(context),
      this.buildGoSumFile(),
      ...this.goScriptsService.buildScriptFiles(context.model),
    ];
  }

  /**
   * Writes `go.mod`: the module path, the `go` directive, and the runtime's requirements in two
   * blocks, direct then indirect, as H's is laid out (H:go.mod@8dd4897).
   *
   * @param context - the SDK.
   * @returns the file.
   */
  private buildGoModFile(context: IGoSdkContext): IOutputFile {
    const blocks = [false, true].map((isIndirect) =>
      goModuleRequirements
        .filter((requirement) => requirement.isIndirect === isIndirect)
        .map(({ path, version }) => `\t${path} ${version}${isIndirect ? ' // indirect' : ''}`)
        .join('\n'),
    );
    const requires = blocks.map((block) => `require (\n${block}\n)\n`).join('\n');
    return {
      path: 'go.mod',
      content: `module ${context.modulePath}\n\ngo ${context.goVersion}\n\n${requires}`,
    };
  }

  /**
   * Writes `go.sum`: for each module version, its source line when the build needs the source, then its
   * `go.mod` line, as `go mod tidy` lays them out.
   *
   * @returns the file.
   */
  private buildGoSumFile(): IOutputFile {
    const lines = goModuleSums.flatMap(({ path, version, sourceHash, goModHash }) => [
      ...(sourceHash === null ? [] : [`${path} ${version} ${sourceHash}`]),
      `${path} ${version}/go.mod ${goModHash}`,
    ]);
    return { path: 'go.sum', content: `${lines.join('\n')}\n` };
  }
}
