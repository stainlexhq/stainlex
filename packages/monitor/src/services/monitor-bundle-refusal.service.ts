import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { type IToolchain, ToolchainKind } from '@stainlex/writer-kit';

import { denoLambdaPlatform } from '../constants/deno-setup.constant.js';
import {
  bundleRefusedWarningCodes,
  bundledCheckDirectory,
  bundleRuntimeFileName,
  bundleTargetLayouts,
  linuxX64ElfHeader,
} from '../constants/monitor-bundle.constant.js';
import { settingsFileName } from '../constants/monitor-settings.constant.js';
import { BundleApiModelNeed } from '../enums/bundle-api-model-need.enum.js';
import type { MonitorBundleTarget } from '../enums/monitor-bundle-target.enum.js';
import type { ICheckFileLoad } from '../interfaces/i-check-file-load.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorBundleRequest } from '../interfaces/i-monitor-bundle-request.js';
import type { IMonitorBundleSummary } from '../interfaces/i-monitor-bundle-summary.js';
import type { IPreflightScope } from '../interfaces/i-preflight-scope.js';
import type { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { CheckPreflightService } from './check-preflight.service.js';

/** The step scripts a check can hold. */
const scriptPhases = ['before', 'after'] as const;

/** Bytes in a mebibyte, for the size refusal's text. */
const mebibyte = 1024 * 1024;

/** What a missing-`DENO_DIR` refusal tells the user to do. */
const setupDenoHint = 'Run `stainlex monitor setup`';

/** What a missing-Deno refusal tells the user to do: the layer's Deno is Linux x64, whatever machine bundles. */
const setupLayerDenoHint = `Run \`stainlex monitor setup --platform ${denoLambdaPlatform}\``;

/**
 * Decides every reason `monitor bundle` refuses, before anything is written (F48, M16 design §6, rulings and review
 * fix round 1 of 2026-12-12), and how much the bundle needs the SDK model.
 *
 * @remarks
 * Each finder returns `Monitor/*` Errors and never throws for a user-reachable state: a missing runtime, an unseeded
 * Deno or `DENO_DIR`, a Deno for another platform, a literal secret, a script on Workers, a bundle over its limit or
 * an occupied output directory.
 */
export class MonitorBundleRefusalService {
  private readonly checkPreflightService: CheckPreflightService;

  /**
   * @param checkFileDiagnosticService - locates a refused script in its check file.
   * @param startDirectory - what a relative path is resolved against; the process's directory by default.
   */
  constructor(
    private readonly checkFileDiagnosticService: CheckFileDiagnosticService,
    private readonly startDirectory = '.',
  ) {
    this.checkPreflightService = new CheckPreflightService(checkFileDiagnosticService);
  }

  /**
   * Raises a Warning `monitor bundle` refuses to an Error (`bundleRefusedWarningCodes`): a literal secret never reaches
   * a deploy artefact. `monitor run` keeps it a Warning; the catalogue allows both.
   *
   * @param diagnostic - one of the load's diagnostics.
   * @returns it unchanged, or as an Error saying the bundle refuses it.
   */
  toBundleSeverity(diagnostic: IDiagnostic): IDiagnostic {
    return bundleRefusedWarningCodes.includes(diagnostic.code)
      ? {
          ...diagnostic,
          severity: DiagnosticSeverity.error,
          message: `${diagnostic.message} monitor bundle refuses it: a deploy artefact never holds a literal secret.`,
        }
      : diagnostic;
  }

  /**
   * @param target - the runner.
   * @param load - the loaded checks.
   * @returns one `Monitor/BundleScriptUnsupported` per script when the target runs none, located at the script.
   */
  findScriptRefusals(target: MonitorBundleTarget, load: ICheckFileLoad): IDiagnostic[] {
    if (bundleTargetLayouts[target].areScriptsSupported) {
      return [];
    }
    return load.checks.flatMap((check) =>
      check.steps.flatMap((step) =>
        scriptPhases
          .filter((phase) => step.config.scripts?.[phase] !== undefined)
          .map((phase) =>
            this.checkFileDiagnosticService.build(
              'Monitor/BundleScriptUnsupported',
              DiagnosticSeverity.error,
              `${check.path}: step ${step.index} ("${step.label}") has a ${phase} script, which ${target} cannot run: it has no Deno. Remove the script, or bundle the check for aws-lambda.`,
              this.checkFileDiagnosticService.locate(check.path, check.positions, [
                'steps',
                String(step.index - 1),
                'scripts',
                phase,
              ]),
            ),
          ),
      ),
    );
  }

  /**
   * @param target - the runner.
   * @param load - the loaded checks and `config.yml`.
   * @returns one `Monitor/BundleChannelUnsupported` per email channel when the target has no raw TCP to send SMTP
   *   (Workers), as it refuses scripts; otherwise none.
   */
  findChannelRefusals(target: MonitorBundleTarget, load: ICheckFileLoad): IDiagnostic[] {
    if (bundleTargetLayouts[target].isEmailSupported) {
      return [];
    }
    return Object.entries(load.settings.channels ?? {})
      .filter(([, channel]) => channel.email !== undefined)
      .map(([name]) =>
        this.toError(
          'Monitor/BundleChannelUnsupported',
          `${bundledCheckDirectory}/${settingsFileName}: channel "${name}" is an email channel, which ${target} cannot send: it has no raw TCP for SMTP. Use a Slack, PagerDuty or webhook channel for this bundle, or bundle for aws-lambda.`,
        ),
      );
  }

  /**
   * Checks that everything the bundle copies exists, before anything is measured or written.
   *
   * @param request - the target, the runtimes, the toolchain and the seeded `DENO_DIR`.
   * @param load - the loaded checks; the layer is needed only when a Lambda check has a script.
   * @returns `Monitor/BundleRuntimeMissing` for a missing prebuilt runtime (a broken install), and
   *   `Monitor/BundleScriptUnsupported` for a layer whose Deno is missing or not Linux x86-64, or whose `DENO_DIR` is
   *   not seeded.
   */
  findSourceRefusals(request: IMonitorBundleRequest, load: ICheckFileLoad): IDiagnostic[] {
    const runtime = join(request.runtimeDirectory, request.target, bundleRuntimeFileName);
    const runtimeRefusals = existsSync(runtime)
      ? []
      : [
          this.toError(
            'Monitor/BundleRuntimeMissing',
            `No prebuilt ${request.target} runtime at ${runtime}: the @stainlex/monitor-runners install is incomplete. Reinstall stainlex, or run \`pnpm build\` in a stainlex checkout.`,
          ),
        ];
    const hasScripts = load.checks.some((check) => this.hasScripts(check));
    const isLayerNeeded = bundleTargetLayouts[request.target].areScriptsSupported && hasScripts;
    return [
      ...runtimeRefusals,
      ...(isLayerNeeded ? this.findDenoRefusals(request.toolchain) : []),
      ...(isLayerNeeded ? this.findDenoDirectoryRefusals(request.denoDirectory) : []),
    ];
  }

  /**
   * How much the bundle needs the SDK model. `required` follows `monitor run`: a check that would load it in its own
   * environment (`CheckPreflightService.requiresApiModel`). `optional` covers a base-URL reader whose own environment
   * gives a base URL, which a deploy-time `STAINLEX_MONITOR_ENVIRONMENT` may replace.
   *
   * @param load - the loaded checks and the environments file.
   * @returns the need.
   */
  findApiModelNeed(load: ICheckFileLoad): BundleApiModelNeed {
    const scope = this.toOwnScope(load);
    if (load.checks.some((check) => this.checkPreflightService.requiresApiModel(check, scope))) {
      return BundleApiModelNeed.required;
    }
    return load.checks.some((check) => this.checkPreflightService.readsBaseUrl(check))
      ? BundleApiModelNeed.optional
      : BundleApiModelNeed.none;
  }

  /**
   * One `Monitor/ApiModelUnavailable` per check that needs the model in its own environment, as `monitor run` raises
   * it; the bundle refuses, since the runner would skip the check.
   *
   * @param load - the loaded checks and the environments file.
   * @returns the Errors.
   */
  toApiModelUnavailable(load: ICheckFileLoad): IDiagnostic[] {
    const scope = this.toOwnScope(load);
    return load.checks
      .filter((check) => this.checkPreflightService.requiresApiModel(check, scope))
      .map((check) =>
        this.toError(
          'Monitor/ApiModelUnavailable',
          `Check "${check.file.name}" needs the SDK model (a call step, a matchesSchema assertion, a base URL from the spec, or an environment only the SDK model names), and it could not be built from the spec and config, so nothing was bundled: the runner would skip the check. Fix the config or spec errors reported above.`,
        ),
      );
  }

  /** `Monitor/BundleTooLarge` when the bundle is over its runner's limit. */
  findSizeRefusal(summary: IMonitorBundleSummary): IDiagnostic[] {
    const layout = bundleTargetLayouts[summary.target];
    if (summary.unzippedBytes <= layout.sizeLimitBytes) {
      return [];
    }
    const size = (summary.unzippedBytes / mebibyte).toFixed(1);
    return [
      this.toError(
        'Monitor/BundleTooLarge',
        `The ${summary.target} bundle would be ${size} MiB, over the limit of ${layout.sizeLimitText}. Split the checks across several bundles.`,
      ),
    ];
  }

  /** `Monitor/ImportTargetExists` when the output path is a file or a directory that is not empty. */
  findOccupiedOutput(outputDirectory: string): IDiagnostic[] {
    const path = resolve(this.startDirectory, outputDirectory);
    const isOccupied =
      existsSync(path) && (!statSync(path).isDirectory() || readdirSync(path).length > 0);
    return isOccupied
      ? [
          this.toError(
            'Monitor/ImportTargetExists',
            `${outputDirectory} is not an empty directory, and monitor bundle writes only into an absent or empty one. Delete it or choose another with --out.`,
          ),
        ]
      : [];
  }

  /**
   * The pre-flight scope of each check's own environment: no deploy-time environment, no process environment (the
   * bundle reads none) and no model yet.
   */
  private toOwnScope(load: ICheckFileLoad): IPreflightScope {
    return {
      environment: {},
      environmentName: null,
      environmentsFile: load.environments,
      apiModel: null,
    };
  }

  /** Whether a check has a `before` or `after` script. */
  private hasScripts(check: ILoadedCheck): boolean {
    return check.steps.some(({ config }) =>
      scriptPhases.some((phase) => config.scripts?.[phase] !== undefined),
    );
  }

  /**
   * The layer's Deno: found, present, and a Linux x86-64 executable, which the `x86_64` function runs. The seeded Deno
   * is the build machine's own, so a bundle built on Windows or macOS would ship a binary Lambda cannot start.
   */
  private findDenoRefusals(toolchain: IToolchain): IDiagnostic[] {
    let denoBinary: string;
    try {
      denoBinary = toolchain.resolve(ToolchainKind.deno);
    } catch (error) {
      if (!(error instanceof Error)) {
        throw error;
      }
      return [this.toDenoError(`No Deno was found (${error.message})`)];
    }
    if (!existsSync(denoBinary)) {
      return [this.toDenoError(`No Deno is at ${denoBinary}`)];
    }
    if (!this.isLinuxX64Executable(denoBinary)) {
      return [
        this.toError(
          'Monitor/BundleScriptUnsupported',
          `The Deno at ${denoBinary} is not a Linux x86-64 executable, and the aws-lambda layer runs the checks' scripts on Linux x86-64. Build the bundle on Linux x64 (for example in CI), or point STAINLEX_TOOLCHAIN_DENO at a Linux x64 Deno.`,
        ),
      ];
    }
    return [];
  }

  /** The layer's `DENO_DIR`: a directory holding the seeded cache. */
  private findDenoDirectoryRefusals(denoDirectory: string): IDiagnostic[] {
    const isSeeded =
      existsSync(denoDirectory) &&
      statSync(denoDirectory).isDirectory() &&
      readdirSync(denoDirectory).length > 0;
    return isSeeded
      ? []
      : [
          this.toError(
            'Monitor/BundleScriptUnsupported',
            `No seeded DENO_DIR is at ${denoDirectory}, and the aws-lambda layer ships it for the checks' scripts. ${setupDenoHint}, or set STAINLEX_DENO_DIR to the seeded cache.`,
          ),
        ];
  }

  /** A missing-Deno refusal naming the fix. */
  private toDenoError(cause: string): IDiagnostic {
    return this.toError(
      'Monitor/BundleScriptUnsupported',
      `${cause}, and the aws-lambda layer runs the checks' scripts with it. ${setupLayerDenoHint}, or set STAINLEX_TOOLCHAIN_DENO to a Linux x64 Deno.`,
    );
  }

  /** Whether a file starts with the ELF header of a Linux (or System V) x86-64 executable (`linuxX64ElfHeader`). */
  private isLinuxX64Executable(path: string): boolean {
    const header = new Uint8Array(linuxX64ElfHeader.length);
    const descriptor = openSync(path, 'r');
    try {
      readSync(descriptor, header, 0, header.length, 0);
    } finally {
      closeSync(descriptor);
    }
    const view = new DataView(header.buffer);
    return (
      linuxX64ElfHeader.identity.every((byte, index) => header[index] === byte) &&
      linuxX64ElfHeader.osAbis.includes(view.getUint8(linuxX64ElfHeader.osAbiOffset)) &&
      linuxX64ElfHeader.types.includes(view.getUint16(linuxX64ElfHeader.typeOffset, true)) &&
      view.getUint16(linuxX64ElfHeader.machineOffset, true) === linuxX64ElfHeader.machine
    );
  }

  /** An Error with no location. */
  private toError(code: string, message: string): IDiagnostic {
    return {
      code,
      severity: DiagnosticSeverity.error,
      message,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };
  }
}
