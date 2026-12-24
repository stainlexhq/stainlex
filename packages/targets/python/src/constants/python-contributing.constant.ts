/**
 * Writes `CONTRIBUTING.md` for a Python SDK (F22, F34), so the README's `See [the contributing
 * documentation](./CONTRIBUTING.md)` link resolves.
 *
 * @param clientName - the client's name, for the title.
 * @param packageName - the import package, whose `lib/` directory holds custom code.
 * @param isUv - whether the repository is managed with uv (else Rye), as `scripts/bootstrap` is.
 * @returns the file's text. The prose is stainlex's own, written from what the writer generates
 *   (`PythonScriptsService`: `scripts/bootstrap`, `format`, `lint`, `mock`, `test`) and shaped by the
 *   two pinned guides, which agree on the section order: setting up the environment, with and without
 *   the manager (`A CONTRIBUTING.md:5-37@40155da`, `GP CONTRIBUTING.md:1-33@a64efa1`); modifying code
 *   (`A CONTRIBUTING.md:39-43@40155da`, `GP CONTRIBUTING.md:35-39@a64efa1`); using the repository from
 *   source, where the build command is `uv build` or `rye build` (`A CONTRIBUTING.md:62-88@40155da`,
 *   `GP CONTRIBUTING.md:58-84@a64efa1`); running tests (`A CONTRIBUTING.md:90-100@40155da`,
 *   `GP CONTRIBUTING.md:86-96@a64efa1`); linting and formatting (`A CONTRIBUTING.md:122-137@40155da`,
 *   `GP CONTRIBUTING.md:98-113@a64efa1`).
 *   UNCONFIRMED: the title line (neither guide has one) and that `src/<package>/lib/` is where custom code
 *   goes (A and GP name it, with `examples/`, as the directory their generator never modifies, and
 *   this writer writes nothing there). Left out: the examples section (`examples/` is not written), the
 *   snapshot section (`A CONTRIBUTING.md:102-120@40155da`: the writer's tests use no inline-snapshot)
 *   and the publishing section (the writer writes no `bin/publish-pypi`).
 */
export function renderPythonContributingGuide(
  clientName: string,
  packageName: string,
  isUv: boolean,
): string {
  const manager = isUv ? 'uv' : 'Rye';
  const syncCommand = isUv ? 'uv sync --all-extras' : 'rye sync --all-features';
  const runPrefix = isUv ? 'uv run' : 'rye run';
  const buildCommand = isUv ? 'uv build' : 'rye build';
  return `${[
    `# Contributing to the ${clientName} Python library`,
    [
      '## Setting up the environment',
      `This repository uses ${manager} to manage its dependencies. Clone it, then run the bootstrap script from its root:`,
      ['```sh', './scripts/bootstrap', '```'].join('\n'),
      `If you would rather install ${manager} yourself, sync the dependencies with:`,
      ['```sh', syncCommand, '```'].join('\n'),
      `Run scripts with \`${runPrefix} python script.py\`, or activate the virtual environment and leave the prefix off:`,
      ['```sh', 'source .venv/bin/activate', 'python script.py', '```'].join('\n'),
      `Without ${manager}, use the Python version in \`.python-version\`, create a virtual environment and install the development dependencies the bootstrap script locks:`,
      ['```sh', 'pip install -r requirements-dev.lock', '```'].join('\n'),
    ].join('\n\n'),
    [
      '## Modifying/Adding code',
      `Most of this repository is generated from the API description, and a regeneration overwrites it. Put hand-written code in \`src/${packageName}/lib/\` rather than editing generated files, so that it survives every regeneration.`,
    ].join('\n\n'),
    [
      '## Using the repository from source',
      'To use a clone of the repository, build it into the `dist/` directory, which gets a `.tar.gz` of the sources and a `.whl`, then install the wheel:',
      [
        '```sh',
        `${buildCommand}  # or: python -m build`,
        'pip install ./path-to-wheel-file.whl',
        '```',
      ].join('\n'),
    ].join('\n\n'),
    [
      '## Running tests',
      'Most tests run against a mock server built from the API description. `./scripts/test` starts one unless `TEST_API_BASE_URL` is set; `./scripts/mock` starts it on its own:',
      ['```sh', './scripts/mock', '```'].join('\n'),
      ['```sh', './scripts/test', '```'].join('\n'),
    ].join('\n\n'),
    [
      '## Linting and formatting',
      'This repository uses [ruff](https://github.com/astral-sh/ruff) to lint and format its code. To lint:',
      ['```sh', './scripts/lint', '```'].join('\n'),
      'To format the code and fix every issue ruff can fix:',
      ['```sh', './scripts/format', '```'].join('\n'),
    ].join('\n\n'),
  ].join('\n\n')}\n`;
}
