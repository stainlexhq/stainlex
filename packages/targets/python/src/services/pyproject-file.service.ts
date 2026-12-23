import type { ISdkModel } from '@stainlex/sdk-model';
import { initialSdkVersion, type IOutputFile } from '@stainlex/writer-kit';

import {
  classifiersAfterVersions,
  classifiersBeforeVersions,
  renderHatchBuildSystemLines,
  renderProjectUrlLines,
  renderReadmeHookLines,
  renderRyeFormLines,
  uvFormLines,
} from '../constants/pyproject-package-manager.constant.js';
import {
  mypySectionLines,
  packageNameToken,
  pyrightSectionLines,
  pytestSectionLines,
  projectToken,
  pythonVersionToken,
  ruffSectionLines,
  ruffTargetToken,
} from '../constants/pyproject-tool-sections.constant.js';
import { defaultRequiresPython } from '../constants/python-target.constant.js';
import {
  ryeDevLockHeaderLines,
  ryeDevLockPackages,
  ryeStandardwebhooksDevLockPackage,
} from '../constants/rye-dev-lock.constant.js';
import { uvDevLockHeaderLines, uvDevLockPackages } from '../constants/uv-dev-lock.constant.js';
import { hasWrittenVerifiedWebhookMethod } from '../constants/webhook-method.constant.js';
import { ruffSettings } from '../constants/ruff-settings.constant.js';
import type { IDevLockPackage } from '../interfaces/i-dev-lock-package.js';
import type { PythonLayoutService } from './python-layout.service.js';
import type { PythonVersionRangeService } from './python-version-range.service.js';

/**
 * Writes `pyproject.toml` (F22, M5 task 419): the project table, the Rye or uv package-manager form, the
 * Hatchling build tables and the tool sections; and `requirements-dev.lock` in the same form (M18 task 1353).
 *
 * @remarks
 * Every shape is the observed one (`wiki/03-stainless-reference/python-output-observed-v1.md`, topic 2):
 * - The dependencies are the ranges I and O declare, with the typing-extensions, anyio, distro and
 *   sniffio entries the runtime imports (`O pyproject.toml:11-18@b90fe1f`).
 * - `requires-python` is `options.python_version_range`, else `>= 3.9`. The Python classifiers, the
 *   pyright version and the ruff target follow its lowest version, and the classifiers its upper bound.
 * - The ruff target is `ruffSettings`' (`py38`, which the observed SDKs write for a 3.9 floor,
 *   `I pyproject.toml:216@12b6674`) at the 3.9 floor, else `py3<minor>` (openai-python writes `py310`
 *   under 3.10, `P pyproject.toml:257@5e36cd3`).
 * - The form is uv when the SDK model says so (`options.use_uv`, else the edition: `python.2025-11-20`
 *   and later, resolved by the model), else Rye.
 * - `requirements-dev.lock` is written in the form's own shape (H-20 (a), task 1353; reference SDKs v3, U-16): the
 *   Rye form as lumaai-python writes it, the uv form as A exports it, from tables resolved once from pinned inputs,
 *   never at build time (P3). It pins pydantic, so a check environment or a user's `rye sync` does not resolve a
 *   pydantic past the one the runtime is checked against (design 3 §9.4, B4). `requirements.lock` and `uv.lock` are
 *   not written.
 * - The `standardwebhooks` extra is written by `renderOptionalDependencies` when the SDK writes a
 *   verified webhook method (task 416); the `websockets` extra is not, since no WebSocket method is.
 * - The Rye form also lists `standardwebhooks` as a dev dependency then (`L pyproject.toml:63@a345491`,
 *   which is a Rye project). The uv form does not: no observed uv SDK has a webhook method, so where
 *   it would go is UNCONFIRMED.
 */
export class PyprojectFileService {
  /**
   * @param pythonLayoutService - names the package.
   * @param pythonVersionRangeService - reads the version range.
   */
  constructor(
    private readonly pythonLayoutService: PythonLayoutService,
    private readonly pythonVersionRangeService: PythonVersionRangeService,
  ) {}

  /**
   * Builds `pyproject.toml`.
   *
   * @param model - the SDK model.
   * @returns the file. It carries no generated-file header: it is not Python source.
   */
  buildPyproject(model: ISdkModel): IOutputFile {
    const packageName = this.pythonLayoutService.requirePackageName(model);
    const target = model.pythonTarget;
    const requiresPython = target?.pythonVersionRange ?? defaultRequiresPython;
    const lowestMinor = this.pythonVersionRangeService.findLowestMinor(requiresPython);
    const ruffTarget = lowestMinor === 9 ? ruffSettings['target-version'] : `py3${lowestMinor}`;
    const repository = this.readRepository(model);
    const tables = [
      this.renderProjectTable(model, packageName, requiresPython, repository !== null),
      renderProjectUrlLines(repository),
      this.renderOptionalDependencies(model),
      target?.useUv === true
        ? uvFormLines
        : renderRyeFormLines(hasWrittenVerifiedWebhookMethod(model) ? ['standardwebhooks'] : []),
      renderHatchBuildSystemLines(repository !== null),
      renderReadmeHookLines(repository),
      pytestSectionLines,
      pyrightSectionLines,
      mypySectionLines,
      ruffSectionLines,
    ];
    const content = tables
      .filter((lines) => lines.length > 0)
      .map((lines) => lines.join('\n'))
      .join('\n\n')
      .replaceAll(packageNameToken, packageName)
      .replaceAll(pythonVersionToken, `3.${lowestMinor}`)
      .replaceAll(ruffTargetToken, ruffTarget);
    return { path: 'pyproject.toml', content: `${content}\n` };
  }

  /**
   * Builds `requirements-dev.lock` in the SDK's form: the Rye form's header and the 3.9 Linux resolution with every
   * extra, plus `standardwebhooks` when the SDK writes a verified webhook method, or the uv form's header and its
   * universal resolution, each package followed by its `# via` lines.
   *
   * @param model - the SDK model.
   * @returns the file. It carries no generated-file header, as neither observed lock does.
   */
  buildDevLock(model: ISdkModel): IOutputFile {
    const projectName = (
      model.pythonTarget?.projectName ?? this.pythonLayoutService.requirePackageName(model)
    )
      .toLowerCase()
      .replaceAll(/[-_.]+/gu, '-');
    const isUvForm = model.pythonTarget?.useUv === true;
    const webhookPackages = hasWrittenVerifiedWebhookMethod(model)
      ? [ryeStandardwebhooksDevLockPackage]
      : [];
    const packages = isUvForm
      ? uvDevLockPackages
      : [...ryeDevLockPackages, ...webhookPackages].sort((left, right) =>
          left.name < right.name ? -1 : Number(left.name > right.name),
        );
    const lines = [
      ...(isUvForm ? uvDevLockHeaderLines : ryeDevLockHeaderLines),
      ...packages.flatMap((lockPackage) =>
        this.renderLockPackage(lockPackage, projectName, isUvForm),
      ),
    ];
    return { path: 'requirements-dev.lock', content: `${lines.join('\n')}\n` };
  }

  /**
   * One locked package: `name==version`, with its marker in the uv form, then its dependants, sorted, as Rye writes
   * them (`    # via a` each) or as uv does (`    # via a` for one, else `    # via` and `    #   a` each).
   */
  private renderLockPackage(
    lockPackage: IDevLockPackage,
    projectName: string,
    isUvForm: boolean,
  ): string[] {
    const marker = isUvForm && lockPackage.marker !== null ? ` ; ${lockPackage.marker}` : '';
    const dependants = lockPackage.dependants
      .map((dependant) => (dependant === projectToken ? projectName : dependant))
      .sort((left, right) => (left < right ? -1 : Number(left > right)));
    const viaLines =
      isUvForm && dependants.length > 1
        ? ['    # via', ...dependants.map((dependant) => `    #   ${dependant}`)]
        : dependants.map((dependant) => `    # via ${dependant}`);
    return [`${lockPackage.name}==${lockPackage.version}${marker}`, ...viaLines];
  }

  /**
   * Reads the SDK's repository from the resolved `production_repo`, which the project URLs and the
   * readme hook are written from (F22, F37, task 1377).
   *
   * @param model - the SDK model.
   * @returns `org/repo` without its `#branch`, or `null` when no repository resolves.
   */
  private readRepository(model: ISdkModel): string | null {
    const [repository = ''] = (model.pythonTarget?.productionRepo ?? '').split('#');
    return repository === '' ? null : repository;
  }

  /**
   * The `[project]` table (`I pyproject.toml:1-37@12b6674`): name, version, the dynamic readme when
   * the readme hook is written (`H pyproject.toml:5@9be4f05`), the dependencies, the Python range and
   * the classifiers.
   */
  private renderProjectTable(
    model: ISdkModel,
    packageName: string,
    requiresPython: string,
    hasReadmeHook: boolean,
  ): string[] {
    const target = model.pythonTarget;
    return [
      '[project]',
      `name = ${JSON.stringify(target?.projectName ?? packageName)}`,
      `version = ${JSON.stringify(initialSdkVersion)}`,
      ...(hasReadmeHook ? ['dynamic = ["readme"]'] : []),
      'dependencies = [',
      '    "httpx>=0.23.0, <1",',
      '    "pydantic>=1.9.0, <3",',
      '    "typing-extensions>=4.14, <5",',
      '    "anyio>=3.5.0, <5",',
      '    "distro>=1.7.0, <2",',
      '    "sniffio",',
      ']',
      `requires-python = ${JSON.stringify(requiresPython)}`,
      'classifiers = [',
      ...this.listClassifiers(requiresPython, target?.licenseClassifier).map(
        (classifier, index, all) =>
          `  ${JSON.stringify(classifier)}${index < all.length - 1 ? ',' : ''}`,
      ),
      ']',
    ];
  }

  /**
   * The classifiers: the typing and audience ones, one per supported minor, the platform and topic
   * ones, then the licence's, last (`I pyproject.toml:21-37@12b6674`), when the config sets one. The
   * licence has no default: every observed SDK's is its customer's (`python-output-observed-v1.md`,
   * topic 2).
   */
  private listClassifiers(requiresPython: string, licenseClassifier: string | undefined): string[] {
    return [
      ...classifiersBeforeVersions,
      ...this.pythonVersionRangeService
        .listSupportedMinors(requiresPython)
        .map((minor) => `Programming Language :: Python :: 3.${minor}`),
      ...classifiersAfterVersions,
      ...(licenseClassifier === undefined ? [] : [licenseClassifier]),
    ];
  }

  /**
   * The `[project.optional-dependencies]` table: the `aiohttp` extra that `DefaultAioHttpClient` names
   * (`I pyproject.toml:43-44@12b6674`, `O pyproject.toml:43-44@b90fe1f`), then, when the SDK writes a
   * verified webhook method, the Standard Webhooks extra under `standardwebhooks_extra_name`, at the
   * range lithic-python declares (`L pyproject.toml:45@a345491`). The scope check refuses the SDK
   * when the name is unset, so none is guessed here. The WebSocket extra is not written: no WebSocket
   * method is (phase 3).
   */
  private renderOptionalDependencies(model: ISdkModel): string[] {
    const webhooksExtraName = model.pythonTarget?.standardwebhooksExtraName;
    return [
      '[project.optional-dependencies]',
      'aiohttp = ["aiohttp", "httpx_aiohttp>=0.1.9"]',
      ...(hasWrittenVerifiedWebhookMethod(model) && webhooksExtraName !== undefined
        ? [`${webhooksExtraName} = ["standardwebhooks >= 1.0.1, < 2"]`]
        : []),
    ];
  }
}
