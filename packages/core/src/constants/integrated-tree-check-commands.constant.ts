import { goMergeEnvironment } from '@stainlex/repo';
import { pythonTarget } from '@stainlex/target-python';
import { goTarget, type IToolCommand, ToolchainKind } from '@stainlex/writer-kit';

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
        env: Object.entries(goMergeEnvironment).map(([name, value]) => ({ name, value })),
      },
    ],
  ],
]);
