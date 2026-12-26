import { goMergeEnvironment, type IIntegratedTreeCheckOutcome } from '@stainlex/repo';
import { cliTarget } from '@stainlex/target-cli';
import { pythonTarget } from '@stainlex/target-python';
import {
  checkConfigDirectoryToken,
  goTarget,
  type IToolCommand,
  ToolchainKind,
} from '@stainlex/writer-kit';

/** The Go merge's pinned environment, as a command's variables. */
const goVetEnvironment = Object.entries(goMergeEnvironment).map(([name, value]) => ({
  name,
  value,
}));

/**
 * The type check post-merge vetting runs over an integrated tree, for each target whose writer
 * declares no lint step (F37, M6b task 570-V), in order of preference: the first whose toolchain
 * resolves runs. TypeScript has none here: it runs its writer's lint step, `tsc --noEmit`, from the
 * writer's check-only configs (ruling G42).
 *
 * @remarks
 * - Python: the pinned pyright (`STAINLEX_TOOLCHAIN_PYRIGHT`, else the pinned package in the user
 *   cache, installed there unless the run is offline; never one on `PATH`), run on the Python
 *   toolchain's interpreter, so it needs that toolchain as mypy does; else mypy through the Python
 *   toolchain (stack decisions v3, S10 and S11). Both read the SDK's own `pyproject.toml` settings.
 * - Go: `go vet ./...`, with the Go merge's pinned environment (offline, no `GOFLAGS`, `GOENV=off`,
 *   `linux`/`amd64`), so a verdict never depends on the machine (P3).
 * - CLI: the same, in the check-only `go.work` that gives it the Go SDK this run integrated, custom
 *   code included (M10 task 835, ruling R82).
 *
 * The choice of these commands is stainlex's own, UNCONFIRMED against Stainless.
 */
export const integratedTreeCheckCommands: ReadonlyMap<string, readonly IToolCommand[]> = new Map([
  [
    pythonTarget,
    [
      { command: 'pyright', toolchain: ToolchainKind.pyright, args: [] },
      { command: 'mypy', toolchain: ToolchainKind.python, args: ['-m', 'mypy', '.'] },
    ],
  ],
  [
    goTarget,
    [
      {
        command: 'go',
        toolchain: ToolchainKind.go,
        args: ['vet', './...'],
        env: goVetEnvironment,
      },
    ],
  ],
  [
    cliTarget,
    [
      {
        command: 'go',
        toolchain: ToolchainKind.go,
        args: ['vet', './...'],
        env: [
          ...goVetEnvironment.filter(({ name }) => name !== 'GOWORK'),
          { name: 'GOWORK', value: `${checkConfigDirectoryToken}/go.work` },
        ],
      },
    ],
  ],
]);

/**
 * The vetting outcome of a target with no language profile, such as M20's docs site: nothing is
 * type-checked, so the tree passes with no command, output, error or flagged path (M20 task 1543).
 * The site's own check, `astro build`, runs in `build`, not in post-merge vetting.
 */
export const notTypeCheckedOutcome: IIntegratedTreeCheckOutcome = {
  isPassed: true,
  command: '',
  outputExcerpt: '',
  flaggedPaths: [],
  errors: [],
  unresolvedModuleErrors: [],
  isUnresolvedImportCascading: false,
  isCheckedAgainstDependency: false,
  treeModuleNames: [],
};
