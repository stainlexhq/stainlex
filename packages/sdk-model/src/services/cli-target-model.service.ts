import {
  type CliOutputFormatName,
  type ICliTargetConfig,
  type IStainlessConfig,
  resolveProductionRepo,
  resolveRepositorySlug,
} from '@stainlex/config';

import { cliOutputFormatByName } from '../constants/cli-output-format.constant.js';
import type { CliOutputFormat } from '../enums/cli-output-format.enum.js';
import type { ICliPublishingModel } from '../interfaces/i-cli-publishing-model.js';
import type { ICliTargetModel } from '../interfaces/i-cli-target-model.js';
import type { IGoTargetModel } from '../interfaces/i-go-target-model.js';
import { CliPublishingModelService } from './cli-publishing-model.service.js';

/** The target name of the CLI. */
const cliTarget = 'cli';

/** The suffix a derived CLI repository or binary name ends in (M10 D209). */
const cliSuffix = '-cli';

/** The suffix of a Go repository's name that a derived CLI repository swaps for `-cli` (M10 D209). */
const goSuffix = '-go';

/**
 * Builds the CLI target model from `targets.cli` (F30, M8 task 707).
 *
 * @remarks
 * The repository and binary name are resolved once here, with M10 D209's derived defaults, so every
 * consumer reads the same values from the model (R56). Nothing else is defaulted except the edition,
 * which the edition service resolves.
 */
export class CliTargetModelService {
  /**
   * Builds the CLI target model.
   *
   * @param config - the validated config.
   * @param goTarget - the Go target model, whose repository and package name the derived defaults
   *   read.
   * @param edition - the CLI's resolved edition: `edition`, else the oldest (`cli.2025-10-08`);
   *   `null` only when `targets.cli` is absent.
   * @returns the model, or `null` when `targets.cli` is absent or skipped.
   */
  buildCliTarget(
    config: IStainlessConfig,
    goTarget: IGoTargetModel | null,
    edition: string | null,
  ): ICliTargetModel | null {
    const cli = config.targets?.cli;
    if (cli === undefined || cli.skip === true || edition === null) {
      return null;
    }
    const repository = this.resolveRepository(cli, config, goTarget);
    const options = cli.options ?? {};
    const publish = new CliPublishingModelService().buildPublishing(
      cli,
      config,
      repository.repositorySlug,
    );
    return {
      target: cliTarget,
      edition,
      ...this.resolveBinaryName(
        cli.binary_name,
        repository.repositorySlug,
        goTarget?.packageName ?? config.organization.name,
      ),
      ...repository,
      goSdkPackage: options.go_sdk_package,
      goSdkVersion: options.go_sdk_version,
      goModulePathOverride: options.go_module_path_override,
      goLanguageVersion: options.go_language_version,
      publish,
      homebrewTapRepo: this.readHomebrewTap(cli, publish),
      defaultFormat: this.toFormat(cli.default_format),
      defaultJsonGetFormat: this.toFormat(cli.default_json_get_format),
      defaultErrorFormat: this.toFormat(cli.default_error_format),
    };
  }

  /** The Homebrew tap the CLI is published to, or `null` when it is published nowhere. */
  private readHomebrewTap(
    { publish }: ICliTargetConfig,
    publishing: ICliPublishingModel | null,
  ): string | null {
    return publishing === null ? null : (publish?.homebrew?.tap_repo ?? null);
  }

  /**
   * Maps a written output format to the model's.
   *
   * @param format - the format as written, or absent.
   * @returns the format, or `undefined` when absent.
   */
  private toFormat(format: CliOutputFormatName | undefined): CliOutputFormat | undefined {
    return format === undefined ? undefined : cliOutputFormatByName[format];
  }

  /**
   * Resolves the CLI repository: `production_repo` as written (`null` names none yet); else the Go
   * repository with a trailing `-go` swapped for `-cli`, or with `-cli` appended (M10 D209).
   */
  private resolveRepository(
    cli: ICliTargetConfig,
    config: IStainlessConfig,
    goTarget: IGoTargetModel | null,
  ): Pick<ICliTargetModel, 'productionRepo' | 'isProductionRepoDerived' | 'repositorySlug'> {
    if (cli.production_repo !== undefined) {
      const productionRepo =
        resolveProductionRepo(cli.production_repo, config.organization.github_org) ?? null;
      return {
        productionRepo,
        isProductionRepoDerived: false,
        repositorySlug: resolveRepositorySlug(productionRepo),
      };
    }
    const goSlug = goTarget?.repositorySlug ?? null;
    if (goSlug === null) {
      return { productionRepo: null, isProductionRepoDerived: false, repositorySlug: null };
    }
    const stem = goSlug.endsWith(goSuffix) ? goSlug.slice(0, -goSuffix.length) : goSlug;
    const derived = `${stem}${cliSuffix}`;
    return { productionRepo: derived, isProductionRepoDerived: true, repositorySlug: derived };
  }

  /**
   * Resolves the binary name: `binary_name`; else the repository's name (cli.md); else, with no
   * repository, the fallback name followed by `-cli`.
   *
   * @param binaryName - `binary_name` as written, or absent.
   * @param repositorySlug - the resolved CLI repository, or `null`.
   * @param fallbackName - the Go package name, else the organisation name.
   */
  private resolveBinaryName(
    binaryName: string | undefined,
    repositorySlug: string | null,
    fallbackName: string,
  ): Pick<ICliTargetModel, 'binaryName' | 'isBinaryNameDerived'> {
    if (binaryName !== undefined) {
      return { binaryName, isBinaryNameDerived: false };
    }
    const repositoryName = repositorySlug?.split('/').at(-1);
    return {
      binaryName: repositoryName ?? `${fallbackName}${cliSuffix}`,
      isBinaryNameDerived: true,
    };
  }
}
