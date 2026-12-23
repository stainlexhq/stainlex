import type { IConformancePythonEnvironment } from '@stainlex/writer-kit';

/**
 * One fixture's Python conformance environment to prepare outside a stainlex source checkout (F20;
 * M18 task 1355, design 3 §9.5): the driver's `IConformancePythonEnvironment`, with where the fixture
 * is.
 */
export interface IConformanceEnvironmentRequest {
  /** What the driver asks for: the Python, the extra requirements and the fixture's venv folder. */
  environment: IConformancePythonEnvironment;
  /** The fixture's SDK, whose `pyproject.toml` lists the dependencies and whose `src` is linked in. */
  sdkPath: string;
  /** The fixture root, under which the fixture's venv is created. */
  fixtureRoot: string;
  /** Whether `conformance --offline` is on: only a cached environment is used, and nothing is installed. */
  isOffline: boolean;
}
