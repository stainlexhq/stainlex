import { ruffSettings } from './ruff-settings.constant.js';

/**
 * The token each tool section uses for the importable package name, replaced where the section is
 * rendered.
 */
export const packageNameToken = '{package}';

/**
 * The token a `requirements-dev.lock` table names the SDK's own project with in a package's dependants, replaced by
 * the project's normalised name where the lock is rendered (`# via <project>`).
 */
export const projectToken = '{project}';

/** The token the pyright and ruff sections use for the lowest supported Python version. */
export const pythonVersionToken = '{pythonVersion}';

/** The token the ruff section uses for its `target-version`. */
export const ruffTargetToken = '{ruffTarget}';

/**
 * The `[tool.pytest.ini_options]` table: the `tests` directory, short tracebacks run in parallel, strict
 * xfail, async tests in auto mode on one session-wide loop, and every warning an error
 * (`I pyproject.toml:131-139@12b6674`, the same text in A, `A pyproject.toml:133-141@40155da`).
 */
export const pytestSectionLines: readonly string[] = [
  '[tool.pytest.ini_options]',
  'testpaths = ["tests"]',
  'addopts = "--tb=short -n auto"',
  'xfail_strict = true',
  'asyncio_mode = "auto"',
  'asyncio_default_fixture_loop_scope = "session"',
  'filterwarnings = [',
  '  "error"',
  ']',
];

/**
 * The `[tool.pyright]` table: strict mode against the lowest supported Python, with the implicit
 * override check on and the overload-overlap, import-cycle and private-usage checks off
 * (`I pyproject.toml:141-159@12b6674`). The pin of pyright itself is in the dev dependencies (`devDependencyHead`).
 */
export const pyrightSectionLines: readonly string[] = [
  '[tool.pyright]',
  'typeCheckingMode = "strict"',
  `pythonVersion = "${pythonVersionToken}"`,
  '',
  'exclude = [',
  '    "_dev",',
  '    ".venv",',
  '    ".nox",',
  '    ".git",',
  ']',
  '',
  'reportImplicitOverride = true',
  'reportOverlappingOverload = false',
  '',
  'reportImportCycles = false',
  'reportPrivateUsage = false',
];

/**
 * The `[tool.mypy]` table and its `black` override: strict-style flags, with the checks pyright already
 * does left off, `_files.py` skipped (mypy cannot narrow its types), and the two error codes the
 * generated tests trip turned off (`I pyproject.toml:161-211@12b6674`).
 */
export const mypySectionLines: readonly string[] = [
  '[tool.mypy]',
  'pretty = true',
  'show_error_codes = true',
  '',
  `exclude = ['src/${packageNameToken}/_files.py', '_dev/.*.py', 'tests/.*']`,
  '',
  'strict_equality = true',
  'implicit_reexport = true',
  'check_untyped_defs = true',
  'no_implicit_optional = true',
  '',
  'warn_return_any = true',
  'warn_unreachable = true',
  'warn_unused_configs = true',
  '',
  'warn_unused_ignores = false',
  'warn_redundant_casts = false',
  '',
  'disallow_any_generics = true',
  'disallow_untyped_defs = true',
  'disallow_untyped_calls = true',
  'disallow_subclassing_any = true',
  'disallow_incomplete_defs = true',
  'disallow_untyped_decorators = true',
  'cache_fine_grained = true',
  '',
  'disable_error_code = "func-returns-value,overload-cannot-match"',
  '',
  '[[tool.mypy.overrides]]',
  'module = "black.files.*"',
  'ignore_errors = true',
  'ignore_missing_imports = true',
];

/**
 * The ruff tables: line length 120, grouped output, docstring code formatting, the selected rules
 * (isort, bugbear, unused imports, missing future annotations, bare except, unused arguments, print,
 * `TYPE_CHECKING` misuse and banned imports), `B006` ignored, `functools.lru_cache` banned in favour of
 * the runtime's own, imports sorted by length, and print allowed in scripts and tests
 * (`I pyproject.toml:213-end@12b6674`). The line length, docstring code formatting and import-sort
 * keys are `ruffSettings`', the settings the formatter reads, declared once; the rest is the linter's.
 */
export const ruffSectionLines: readonly string[] = [
  '[tool.ruff]',
  `line-length = ${String(ruffSettings['line-length'])}`,
  'output-format = "grouped"',
  `target-version = "${ruffTargetToken}"`,
  '',
  '[tool.ruff.format]',
  `docstring-code-format = ${String(ruffSettings.format['docstring-code-format'])}`,
  '',
  '[tool.ruff.lint]',
  'select = [',
  '  "I",',
  '  "B",',
  '  "F401",',
  '  "FA102",',
  '  "E722",',
  '  "ARG",',
  '  "T201",',
  '  "T203",',
  '  "TC004",',
  '  "TID251",',
  ']',
  'ignore = [',
  '  "B006",',
  ']',
  'unfixable = [',
  '  "T201",',
  '  "T203",',
  ']',
  '',
  'extend-safe-fixes = ["FA102"]',
  '',
  '[tool.ruff.lint.flake8-tidy-imports.banned-api]',
  '"functools.lru_cache".msg = "This function does not retain type information for the wrapped function\'s arguments; The `lru_cache` function from `_utils` should be used instead"',
  '',
  '[tool.ruff.lint.isort]',
  `length-sort = ${String(ruffSettings.lint.isort['length-sort'])}`,
  `length-sort-straight = ${String(ruffSettings.lint.isort['length-sort-straight'])}`,
  `combine-as-imports = ${String(ruffSettings.lint.isort['combine-as-imports'])}`,
  `extra-standard-library = ${JSON.stringify(ruffSettings.lint.isort['extra-standard-library'])}`,
  `known-first-party = ["${packageNameToken}", "tests"]`,
  '',
  '[tool.ruff.lint.per-file-ignores]',
  '"bin/**.py" = ["T201", "T203"]',
  '"scripts/**.py" = ["T201", "T203"]',
  '"tests/**.py" = ["T201", "T203"]',
  '"examples/**.py" = ["T201", "T203"]',
];
