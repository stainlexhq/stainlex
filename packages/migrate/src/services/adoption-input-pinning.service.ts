import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import {
  inputsUnpinnedCode,
  reasonedConfirmation,
  specUrlHashPattern,
} from '../constants/adoption-input-pinning.constant.js';
import { shortHashLength } from '../constants/adoption-layout.constant.js';
import { AdoptionRungOutcome } from '../enums/adoption-rung-outcome.enum.js';
import type { IAdoptionInputCandidate } from '../interfaces/i-adoption-input-candidate.js';
import type { IAdoptionInputPinning } from '../interfaces/i-adoption-input-pinning.js';
import type { IAdoptionInputPinningParts } from '../interfaces/i-adoption-input-pinning-parts.js';
import type { IAdoptionInputPinningRequest } from '../interfaces/i-adoption-input-pinning-request.js';
import type { IAdoptionStatsFile } from '../interfaces/i-adoption-stats-file.js';
import type { IHashComparison } from '../interfaces/i-hash-comparison.js';
import type { IPreMigrationConfig } from '../interfaces/i-pre-migration-config.js';
import type { IRungResult } from '../interfaces/i-rung-result.js';

/**
 * Precondition 3 of `stainlex adopt` (F46, M7 design §3.3 step 2, repo adoption §3): the input
 * pinning ladder, which establishes the spec S and config C that produced G0, the tip of
 * `generated`.
 *
 * @remarks
 * - Rungs, every one reported in order: 1, the candidate from `--spec` and `--config`; 2, the raw-byte
 *   MD5s against G0's `config_hash` and `openapi_spec_hash`, which pin on a match and raise
 *   `Adoption/InputHashMismatch` (Error) on a mismatch, with the `openapi_spec_url` SHA-256 reported
 *   for information only (it differs for kernel/hypeman, reference SDKs v1 §3); 3, `configured_endpoints`
 *   against stainlex's count; 4, for a hash-less repo with `--config-repo`, the one config-repo
 *   commit between the generated commit before G0 and G0, date-paired; 5, the exported transformed
 *   spec against stainlex's.
 * - A config `init` migrated no longer has the bytes Stainless hashed. When its MD5 misses, rung 2
 *   hashes the pre-migration bytes git holds instead, only when the Stainless import derives the
 *   candidate from them byte for byte, and its line says so (M19 design §4.6).
 * - Anything short of a rung 2 pin with rung 3 passed and no failed rung raises `Adoption/InputsUnpinned` (Error),
 *   unless a mismatch was already raised. That covers no candidate, a date-paired rung 4, and a
 *   hash-less repo where only rungs 1 and 3 pass. Suppressing it needs a reasoned
 *   `diagnostics.ignored` entry, which the caller applies; it never changes `isPinned`.
 * - Pure in (repository, flags): the candidate's measurements come in with the request, and the
 *   repositories are read only through `GitRepositoryService`, so the trace is the same every time.
 *   Nothing is fetched: the spec URL's hash is read from its name.
 * - UNCONFIRMED, stainlex's own choices: rung 4 reads the config repository's workspace file at its
 *   `HEAD`, takes G0's first parent as the generated commit before it (no lower bound for a root
 *   G0), checks the window on committer time, and requires the candidate's config (and a
 *   single-file spec) to be that commit's blobs, because rung 3 can only count the candidate.
 *   Without `--spec` and `--config`, the caller measures that commit as the candidate (task 620),
 *   and its rung 1 line names the commit.
 * - The repositories are read in `adopt`'s scratch clone, never in place.
 */
export class AdoptionInputPinningService {
  /**
   * @param parts - the rung 4 service, and the pre-migration lookup of rung 2: the two that read git.
   */
  constructor(private readonly parts: IAdoptionInputPinningParts) {}

  /**
   * Runs the ladder.
   *
   * @param request - the repository, its layout, the candidate, the config repository and the collector.
   * @returns every rung's trace line and whether the inputs are pinned.
   * @throws GitCommandFailedException when git cannot read either repository.
   */
  async pin(request: IAdoptionInputPinningRequest): Promise<IAdoptionInputPinning> {
    const { candidate, layout } = request;
    const { stats } = layout;
    const countRung = this.checkEndpointCount(stats, candidate);
    const preMigrationConfig = await this.findPreMigrationConfig(stats, candidate);
    const rungs: readonly IRungResult[] = [
      this.describeCandidate(candidate),
      this.checkHashes(stats, candidate, preMigrationConfig),
      countRung,
      await this.parts.adoptionDatePairingService.pairByDate(
        request,
        countRung.outcome === AdoptionRungOutcome.passed,
      ),
      this.checkTransformedSpec(candidate),
    ];
    const isPinned =
      rungs[1]?.outcome === AdoptionRungOutcome.pinned &&
      countRung.outcome === AdoptionRungOutcome.passed &&
      rungs.every(({ outcome }) => outcome !== AdoptionRungOutcome.failed);
    this.raiseFindings(request, rungs, isPinned);
    return { rungs, isPinned };
  }

  /**
   * Rung 1: the candidate, from the flags or from rung 4's config-repo commit.
   *
   * @param candidate - the measured candidate, or `null`.
   * @returns the trace line.
   */
  private describeCandidate(candidate: IAdoptionInputCandidate | null): IRungResult {
    if (candidate === null) {
      return this.skip(1, 'no candidate: --spec and --config were not given, or did not load');
    }
    return {
      rung: 1,
      outcome: AdoptionRungOutcome.candidate,
      detail: `${candidate.origin}: spec MD5 ${candidate.specMd5}, config MD5 ${candidate.configMd5}`,
    };
  }

  /**
   * Rung 2: the raw-byte MD5s against G0's hashes, with the spec URL's SHA-256 for information.
   *
   * @param stats - G0's `.stats.yml`, or `null`.
   * @param candidate - the measured candidate, or `null`.
   * @param preMigrationConfig - the bytes `init` migrated the candidate from, whose MD5 then stands
   *   for the config's; `null` to compare the candidate's own.
   * @returns the trace line; `failed` names each mismatch.
   */
  private checkHashes(
    stats: IAdoptionStatsFile | null,
    candidate: IAdoptionInputCandidate | null,
    preMigrationConfig: IPreMigrationConfig | null,
  ): IRungResult {
    if (stats === null || (stats.configHash === null && stats.openapiSpecHash === null)) {
      return this.skip(2, "G0's .stats.yml has no config_hash or openapi_spec_hash");
    }
    if (candidate === null) {
      return this.skip(2, 'no candidate to hash');
    }
    const comparisons = this.listComparisons(stats, candidate, preMigrationConfig);
    const mismatches = comparisons
      .filter(({ expected, actual }) => expected !== actual)
      .map(
        ({ key, expected, actual, of }) =>
          `${key} ${String(expected)} differs from the ${of}'s raw-byte MD5 ${actual}`,
      );
    const urlLine = this.describeUrlHash(stats.openapiSpecUrl, candidate.specSha256);
    if (mismatches.length > 0) {
      return {
        rung: 2,
        outcome: AdoptionRungOutcome.failed,
        detail: `${mismatches.join('; ')}. ${urlLine}`,
      };
    }
    const keys = comparisons.map(({ key }) => key).join(' and ');
    return {
      rung: 2,
      outcome: comparisons.length === 2 ? AdoptionRungOutcome.pinned : AdoptionRungOutcome.passed,
      detail: `${keys} equal the raw-byte MD5s.${this.describeMigration(preMigrationConfig)} ${urlLine}`,
    };
  }

  /**
   * Looks for the bytes a migrated candidate was derived from, when its own MD5 misses G0's.
   *
   * @param stats - G0's `.stats.yml`, or `null`.
   * @param candidate - the measured candidate, or `null`.
   * @returns the bytes' MD5 and where git holds them, or `null` to compare the candidate's own MD5.
   * @throws GitCommandFailedException when git cannot read the renaming commit.
   */
  private async findPreMigrationConfig(
    stats: IAdoptionStatsFile | null,
    candidate: IAdoptionInputCandidate | null,
  ): Promise<IPreMigrationConfig | null> {
    const configHash = stats?.configHash ?? null;
    if (configHash === null || candidate === null || candidate.configMd5 === configHash) {
      return null;
    }
    return this.parts.preMigrationConfigService.find(candidate.configPath);
  }

  /**
   * Pairs each hash G0 carries with the candidate's.
   *
   * @param stats - G0's `.stats.yml`.
   * @param candidate - the measured candidate.
   * @param preMigrationConfig - the bytes whose MD5 stands for the config's, or `null`.
   * @returns one comparison per hash present, the config's first.
   */
  private listComparisons(
    stats: IAdoptionStatsFile,
    candidate: IAdoptionInputCandidate,
    preMigrationConfig: IPreMigrationConfig | null,
  ): readonly IHashComparison[] {
    const comparisons: readonly IHashComparison[] = [
      {
        key: 'config_hash',
        expected: stats.configHash,
        actual: preMigrationConfig?.md5 ?? candidate.configMd5,
        of: 'config',
      },
      {
        key: 'openapi_spec_hash',
        expected: stats.openapiSpecHash,
        actual: candidate.specMd5,
        of: 'spec',
      },
    ];
    return comparisons.filter(({ expected }) => expected !== null);
  }

  /**
   * Says that rung 2 compared the pre-migration config.
   *
   * @param preMigrationConfig - the bytes compared, or `null`.
   * @returns one sentence after a space; empty when the candidate's own MD5 was compared.
   */
  private describeMigration(preMigrationConfig: IPreMigrationConfig | null): string {
    return preMigrationConfig === null
      ? ''
      : ` config_hash is the pre-migration config's, ${preMigrationConfig.source}, from which the Stainless import derives the candidate byte for byte.`;
  }

  /**
   * Words the information-only comparison of the spec URL's SHA-256 with the raw spec's.
   *
   * @param specUrl - `openapi_spec_url`, or `null`.
   * @param specSha256 - the raw single-file spec's SHA-256, or `null` for a spec of several files.
   * @returns one sentence.
   */
  private describeUrlHash(specUrl: string | null, specSha256: string | null): string {
    const urlHash = specUrl === null ? undefined : specUrlHashPattern.exec(specUrl)?.[1];
    if (urlHash === undefined) {
      return 'openapi_spec_url carries no SHA-256.';
    }
    if (specSha256 === null) {
      return "openapi_spec_url's SHA-256 is not compared: the spec has several files.";
    }
    if (urlHash === specSha256) {
      return "openapi_spec_url's SHA-256 matches the raw spec's (information only).";
    }
    return `openapi_spec_url's SHA-256 ${urlHash.slice(0, shortHashLength)}… differs from the raw spec's ${specSha256.slice(0, shortHashLength)}… (information only: Stainless hashed its transformed spec).`;
  }

  /**
   * Rung 3: `configured_endpoints` against stainlex's count for the candidate.
   *
   * @param stats - G0's `.stats.yml`, or `null`.
   * @param candidate - the measured candidate, or `null`.
   * @returns the trace line.
   */
  private checkEndpointCount(
    stats: IAdoptionStatsFile | null,
    candidate: IAdoptionInputCandidate | null,
  ): IRungResult {
    const expected = stats?.configuredEndpoints ?? null;
    const actual = candidate?.configuredEndpointCount ?? null;
    if (expected === null) {
      return this.skip(3, "G0's .stats.yml has no configured_endpoints");
    }
    if (actual === null) {
      return this.skip(3, 'no SDK model to count: no candidate, or its SDK model was not built');
    }
    if (expected !== actual) {
      return {
        rung: 3,
        outcome: AdoptionRungOutcome.failed,
        detail: `configured_endpoints ${String(expected)} differs from stainlex's count ${String(actual)}`,
      };
    }
    return {
      rung: 3,
      outcome: AdoptionRungOutcome.passed,
      detail: `configured_endpoints ${String(expected)} equals stainlex's count`,
    };
  }

  /**
   * Rung 5: stainlex's transformed spec against the exported one.
   *
   * @param candidate - the measured candidate, or `null`.
   * @returns the trace line.
   */
  private checkTransformedSpec(candidate: IAdoptionInputCandidate | null): IRungResult {
    if (candidate === null) {
      return this.skip(5, 'no candidate to transform');
    }
    if (candidate.transformedSpecMatch === null) {
      return this.skip(5, 'no exported transformed spec');
    }
    return candidate.transformedSpecMatch
      ? {
          rung: 5,
          outcome: AdoptionRungOutcome.passed,
          detail: "stainlex's transformed spec equals the exported one",
        }
      : this.fail(5, "stainlex's transformed spec differs from the exported one");
  }

  /**
   * Raises one `Adoption/InputHashMismatch` per failed rung 2, 3 or 5, and `Adoption/InputsUnpinned`
   * when the inputs are not pinned and no mismatch was raised.
   *
   * @param collector - receives them.
   * @param rungs - the trace.
   * @param isPinned - whether the inputs are pinned.
   * @param candidate - the candidate, or `null`.
   */
  private raiseFindings(
    request: IAdoptionInputPinningRequest,
    rungs: readonly IRungResult[],
    isPinned: boolean,
  ): void {
    const { collector } = request;
    const mismatches = rungs.filter(
      ({ rung, outcome }) => outcome === AdoptionRungOutcome.failed && rung !== 4,
    );
    for (const { rung, detail } of mismatches) {
      this.raise(collector, 'Adoption/InputHashMismatch', `Rung ${String(rung)}: ${detail}.`);
    }
    if (isPinned || mismatches.length > 0) {
      return;
    }
    this.raise(
      collector,
      inputsUnpinnedCode,
      this.describeUnpinned(request.layout.stats, rungs[3], request.candidate),
    );
  }

  /**
   * Words why the inputs are not pinned: first what kept a rung from running, then what evidence
   * fell short of a pin.
   *
   * @param stats - G0's `.stats.yml`, or `null`.
   * @param pairing - rung 4's trace line.
   * @param candidate - the candidate, or `null`.
   * @returns the message.
   */
  private describeUnpinned(
    stats: IAdoptionStatsFile | null,
    pairing: IRungResult | undefined,
    candidate: IAdoptionInputCandidate | null,
  ): string {
    if (candidate === null) {
      return 'No spec and config are pinned for G0: give --spec and --config from the export.';
    }
    const configuredEndpoints = stats?.configuredEndpoints ?? null;
    if (stats === null || configuredEndpoints === null) {
      return "G0's .stats.yml has no usable configured_endpoints (the key is missing or not a whole number), so rung 3, which every pin needs, cannot run.";
    }
    if (candidate.configuredEndpointCount === null) {
      return "The candidate's SDK model was not built, so rung 3 cannot check configured_endpoints, which every pin needs: fix --config until it loads.";
    }
    return `${this.describeShortfall(stats, pairing)} ${reasonedConfirmation}`;
  }

  /**
   * Words why the evidence of a candidate whose rung 3 passed falls short of a pin.
   *
   * @param stats - G0's `.stats.yml`.
   * @param pairing - rung 4's trace line.
   * @returns one sentence.
   */
  private describeShortfall(stats: IAdoptionStatsFile, pairing: IRungResult | undefined): string {
    if (pairing?.outcome === AdoptionRungOutcome.datePaired) {
      return `The inputs are date-paired only: ${pairing.detail}.`;
    }
    if (pairing?.outcome === AdoptionRungOutcome.failed) {
      return `Rung 4 did not pair the inputs: ${pairing.detail}.`;
    }
    const hashCount = [stats.configHash, stats.openapiSpecHash].filter(
      (hash) => hash !== null,
    ).length;
    return hashCount === 1
      ? "G0's .stats.yml has only one of config_hash and openapi_spec_hash, so rung 2 cannot pin."
      : "Only the endpoint count supports --spec and --config, because G0's .stats.yml has no hashes.";
  }

  /** A skipped rung's trace line. */
  private skip(rung: number, detail: string): IRungResult {
    return { rung, outcome: AdoptionRungOutcome.skipped, detail };
  }

  /** A failed rung's trace line. */
  private fail(rung: number, detail: string): IRungResult {
    return { rung, outcome: AdoptionRungOutcome.failed, detail };
  }

  /**
   * Raises one Error.
   *
   * @param collector - receives it.
   * @param code - the diagnostic code.
   * @param message - the sentence.
   */
  private raise(collector: DiagnosticCollector, code: string, message: string): void {
    collector.add({
      code,
      severity: DiagnosticSeverity.error,
      message,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    });
  }
}
