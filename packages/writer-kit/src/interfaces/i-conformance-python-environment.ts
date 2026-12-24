/**
 * The Python environment a conformance driver asks the runner to prepare for each fixture when it runs
 * outside a stainlex source checkout, from the installed package (F20; M18 task 1355, design 3 §9.5).
 *
 * @remarks
 * The runner installs it once into the user cache, online on first use, and gives each fixture its own
 * venv at `venvDirectoryName` over it, with the fixture's SDK linked in. In a checkout the driver builds
 * its venv itself from the seeded caches and asks for none.
 */
export interface IConformancePythonEnvironment {
  /** The Python the venv is created on, such as `3.14`; uv may download a managed one when none is found. */
  pythonVersion: string;
  /** What is installed beside the SDK's own dependencies, such as `pydantic>=2`. */
  requirements: readonly string[];
  /** The fixture's venv, relative to the fixture root, such as `.venv`; the driver's run command uses it. */
  venvDirectoryName: string;
}
