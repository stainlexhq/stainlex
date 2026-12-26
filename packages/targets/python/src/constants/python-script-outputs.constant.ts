import { mockLogFileName } from '@stainlex/writer-kit';

/**
 * What a Python SDK's own scripts leave in its folder (`ITargetWriter.listScriptOutputs`), under Rye and uv
 * alike.
 *
 * @remarks
 * `scripts/bootstrap` leaves the environment and the lock files it resolves; `scripts/lint` and
 * `scripts/test` leave the caches of ruff, mypy, pytest and Python itself, and `scripts/mock` its log. `dist` is
 * the package that the CI's `rye build` or `uv build` writes.
 */
export const pythonScriptOutputs: readonly string[] = [
  '/.venv/',
  '/uv.lock',
  '/requirements.lock',
  '/requirements-dev.lock',
  '/.ruff_cache/',
  '/.mypy_cache/',
  '/.pytest_cache/',
  '__pycache__/*.pyc',
  '/dist/',
  `/${mockLogFileName}`,
];
