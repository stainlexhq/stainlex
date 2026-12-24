import { pyrightGoldenToolchainVersion } from '@stainlex/writer-kit';

import { packageNameToken } from './pyproject-tool-sections.constant.js';

/**
 * The dev dependencies both forms list before Rye's `nox`: the type checkers at their pins, the test
 * stack and the time and ruff helpers (`I pyproject.toml:50-56@12b6674`, `A pyproject.toml:71-77@40155da`).
 */
export const devDependencyHead: readonly string[] = [
  `pyright==${pyrightGoldenToolchainVersion}`,
  'mypy==1.17',
  'respx',
  'pytest',
  'pytest-asyncio',
  'ruff',
  'time-machine',
];

/** The dev dependencies both forms list after Rye's `nox` (`I pyproject.toml:58-61@12b6674`, `A pyproject.toml:78-82@40155da`, less A's `boto3-stubs`). */
export const devDependencyTail: readonly string[] = [
  'dirty-equals>=0.6.0',
  'importlib-metadata>=6.7.0',
  'rich>=13.7.1',
  'pytest-xdist>=3.6.1',
];

/**
 * The Rye form: a managed project, its dev dependencies (with `nox`, which the Pydantic v1 session
 * needs) and the `rye run` scripts that chain format, lint and the type checkers
 * (`I pyproject.toml:46-91@12b6674`, the same in O). Rye pins nothing here: its lock files hold the pins, and
 * stainlex writes `requirements-dev.lock` (`PyprojectFileService.buildDevLock`, task 1353). `format:docs` runs `scripts/utils/ruffen-docs.py`, which the scripts task
 * (M5 task 420) writes, not this one.
 *
 * @param extraDevDependencies - the dev dependencies listed last, after the tail: `standardwebhooks`
 *   when the SDK writes a webhook method (`L pyproject.toml:63@a345491`, the last entry).
 * @returns the lines.
 */
export const renderRyeFormLines = (extraDevDependencies: readonly string[]): string[] => [
  '[tool.rye]',
  'managed = true',
  'dev-dependencies = [',
  ...[...devDependencyHead, 'nox', ...devDependencyTail, ...extraDevDependencies].map(
    (pin) => `    "${pin}",`,
  ),
  ']',
  '',
  '[tool.rye.scripts]',
  'format = { chain = [',
  '  "format:ruff",',
  '  "format:docs",',
  '  "fix:ruff",',
  '  "format:ruff",',
  ']}',
  '"format:docs" = "python scripts/utils/ruffen-docs.py README.md api.md"',
  '"format:ruff" = "ruff format"',
  '',
  '"lint" = { chain = [',
  '  "check:ruff",',
  '  "typecheck",',
  '  "check:importable",',
  ']}',
  '"check:ruff" = "ruff check ."',
  '"fix:ruff" = "ruff check --fix ."',
  '',
  `"check:importable" = "python -c 'import ${packageNameToken}'"`,
  '',
  'typecheck = { chain = [',
  '  "typecheck:pyright",',
  '  "typecheck:mypy"',
  ']}',
  '"typecheck:pyright" = "pyright"',
  `"typecheck:verify-types" = "pyright --verifytypes ${packageNameToken} --ignoreexternal"`,
  '"typecheck:mypy" = "mypy ."',
];

/**
 * The uv form: a managed project that needs uv 0.9, resolves from public PyPI, declares that the two
 * Pydantic major versions never install together, and keeps its dev dependencies and the two Pydantic
 * runs in dependency groups (`A pyproject.toml:52-93@40155da`). A's `mcp` conflict, and the dev tools
 * only A's own tests use, are left out: they belong to A's custom code.
 */
export const uvFormLines: readonly string[] = [
  '[tool.uv]',
  'managed = true',
  'required-version = ">=0.9"',
  'index = [{ url = "https://pypi.org/simple", default = true }]',
  'conflicts = [',
  '    [',
  '      { group = "pydantic-v1" },',
  '      { group = "pydantic-v2" },',
  '    ],',
  ']',
  '',
  '[dependency-groups]',
  'dev = [',
  ...[...devDependencyHead, ...devDependencyTail].map((pin) => `    "${pin}",`),
  ']',
  'pydantic-v1 = [',
  '    "pydantic>=1.9.0,<2",',
  ']',
  'pydantic-v2 = [',
  `    "pydantic~=2.0 ; python_full_version < '3.14'",`,
  `    "pydantic~=2.12 ; python_full_version >= '3.14'",`,
  ']',
];

/**
 * The build tables: Hatchling at the observed pin, the wheel holding the package, and the sdist holding
 * everything but the hidden files (`I pyproject.toml:93-118@12b6674`, the same in A and O). The
 * readme hook's plugin (`hatch-fancy-pypi-readme`) joins the requirements only when the hook is written
 * (`H pyproject.toml:92@9be4f05`, `renderReadmeHookLines`).
 *
 * @param hasReadmeHook - whether the SDK writes the readme hook.
 * @returns the lines.
 */
export function renderHatchBuildSystemLines(hasReadmeHook: boolean): readonly string[] {
  const requirements = hasReadmeHook
    ? '"hatchling==1.26.3", "hatch-fancy-pypi-readme"'
    : '"hatchling==1.26.3"';
  return [
    '[build-system]',
    `requires = [${requirements}]`,
    'build-backend = "hatchling.build"',
    '',
    '[tool.hatch.build]',
    'include = [',
    '  "src/*"',
    ']',
    '',
    '[tool.hatch.build.targets.wheel]',
    `packages = ["src/${packageNameToken}"]`,
    '',
    '[tool.hatch.build.targets.sdist]',
    'include = [',
    '  "/*.toml",',
    '  "/*.json",',
    '  "/*.lock",',
    '  "/*.md",',
    '  "/mypy.ini",',
    '  "/noxfile.py",',
    '  "bin/*",',
    '  "examples/*",',
    '  "src/*",',
    '  "tests/*",',
    ']',
  ];
}

/**
 * The `[project.urls]` table: the Homepage and the Repository, both the SDK's GitHub repository
 * (`H pyproject.toml:37-39@9be4f05`; the same in A, I, L, G and O).
 *
 * @param repository - `org/repo` without a `#branch`, or `null` when no repository resolves.
 * @returns the lines; none without a repository.
 */
export function renderProjectUrlLines(repository: string | null): readonly string[] {
  if (repository === null) {
    return [];
  }
  return [
    '[project.urls]',
    `Homepage = "https://github.com/${repository}"`,
    `Repository = "https://github.com/${repository}"`,
  ];
}

/**
 * The readme hook: the README is the package's dynamic readme, its relative links rewritten to the
 * repository's absolute ones (`H pyproject.toml:118-127@9be4f05`; the same in A, I, L, G and O). Every
 * pinned SDK has a repository; what Stainless writes without one is UNCONFIRMED, so none is written.
 * Every pin links `tree/main`; what it links for a `production_repo` whose `#branch` names another
 * release branch (F37, F38) is UNCONFIRMED, so `main` is kept.
 *
 * @param repository - `org/repo` without a `#branch`, or `null` when no repository resolves.
 * @returns the lines; none without a repository.
 */
export function renderReadmeHookLines(repository: string | null): readonly string[] {
  if (repository === null) {
    return [];
  }
  return [
    '[tool.hatch.metadata.hooks.fancy-pypi-readme]',
    'content-type = "text/markdown"',
    '',
    '[[tool.hatch.metadata.hooks.fancy-pypi-readme.fragments]]',
    'path = "README.md"',
    '',
    '[[tool.hatch.metadata.hooks.fancy-pypi-readme.substitutions]]',
    '# replace relative links with absolute links',
    "pattern = '\\[(.+?)\\]\\(((?!https?://)\\S+?)\\)'",
    `replacement = '[\\1](https://github.com/${repository}/tree/main/\\g<2>)'`,
  ];
}

/**
 * The classifiers before the supported Python versions (`I pyproject.toml:21-23@12b6674`, the same in
 * A and O).
 */
export const classifiersBeforeVersions: readonly string[] = [
  'Typing :: Typed',
  'Intended Audience :: Developers',
];

/** The classifiers after them, the licence's excepted (`I pyproject.toml:30-35@12b6674`; the licence is `:36`). */
export const classifiersAfterVersions: readonly string[] = [
  'Operating System :: OS Independent',
  'Operating System :: POSIX',
  'Operating System :: MacOS',
  'Operating System :: POSIX :: Linux',
  'Operating System :: Microsoft :: Windows',
  'Topic :: Software Development :: Libraries :: Python Modules',
];
