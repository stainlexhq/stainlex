import { type ITargetCheckCommand, TargetCheckStep, ToolchainKind } from '@stainlex/writer-kit';

import {
  devDependencyHead,
  devDependencyTail,
  ryeNoxDependency,
} from './pyproject-package-manager.constant.js';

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
 * The dev dependencies the check commands need, by package name: mypy, `nox` (which the Rye form's
 * `noxfile.py` imports, and pyright checks that file), and the test stack the generated tests and
 * `[tool.pytest.ini_options]` use (`respx`, `pytest-asyncio`, `time-machine`, `dirty-equals`, and
 * `pytest-xdist` for `-n auto`).
 */
const checkDependencyNames: readonly string[] = [
  'mypy',
  ryeNoxDependency,
  'respx',
  'pytest',
  'pytest-asyncio',
  'time-machine',
  'dirty-equals',
  'pytest-xdist',
];

/**
 * The requirements the Python check environment installs beside the SDK's own dependencies and its
 * `aiohttp` extra, taken from the dev dependencies the generated `pyproject.toml` lists, at the same
 * pins (ruling on task 1350, Q2/Q3).
 *
 * @remarks
 * pyright is left out (it is the pinned npm package), and so are the tools no check runs (`ruff`,
 * `rich`) and `importlib-metadata`, a backport for Pythons the environment never uses. Once the SDK
 * writes `requirements-dev.lock` (task 1353), the environment installs from it instead.
 */
export const pythonCheckRequirements: readonly string[] = [
  ...devDependencyHead,
  ryeNoxDependency,
  ...devDependencyTail,
].filter((pin) => checkDependencyNames.includes(/^[A-Za-z0-9_.-]+/u.exec(pin)?.[0] ?? ''));
