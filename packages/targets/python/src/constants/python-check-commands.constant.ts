import { type ITargetCheckCommand, TargetCheckStep, ToolchainKind } from '@stainlex/writer-kit';

/**
 * The Python writer's check commands, in the order they run (F22, F35; M18 task 1350, H-17 (a)):
 * `pyright` then `mypy .` (the lint step, as the generated `scripts/lint` chains them), then `pytest`
 * (the test step), which the build runs against the shipped mock server with `TEST_API_BASE_URL` set
 * to it.
 *
 * @remarks
 * Each runs in the SDK's root under its own `pyproject.toml` settings, inside the Python check
 * environment core prepares (design 3 §9.2): `python` is that environment's interpreter, and pyright
 * is the pinned npm package, given `--pythonpath` with that interpreter, never a pyright on `PATH`.
 */
export const pythonCheckCommands: readonly ITargetCheckCommand[] = [
  { step: TargetCheckStep.lint, command: 'pyright', toolchain: ToolchainKind.pyright, args: [] },
  {
    step: TargetCheckStep.lint,
    command: 'mypy',
    toolchain: ToolchainKind.python,
    args: ['-m', 'mypy', '.'],
  },
  {
    step: TargetCheckStep.test,
    command: 'pytest',
    toolchain: ToolchainKind.python,
    args: ['-m', 'pytest'],
  },
];

/**
 * The packages of `requirements-dev.lock` the Python check environment leaves out (M18 tasks 1350 and 1353): pyright
 * and its `nodeenv` (the checks run the pinned npm pyright), `ruff` (no check runs it) and `importlib-metadata` with
 * its `zipp` (a backport for Pythons the environment never uses). Every other locked package is installed at its
 * locked version, so the checks see the pydantic the runtime is checked against (design 3 §9.4).
 */
export const pythonCheckUnneededPackages: readonly string[] = [
  'pyright',
  'nodeenv',
  'ruff',
  'importlib-metadata',
  'zipp',
];
