import { type IJsonObject, isJsonObject, type JsonValue } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import {
  nothingToDo,
  speakeasyCliChannelReasons,
  speakeasyCliCommandChange,
  speakeasyKeyReasons,
  speakeasyNotImportedGenerationKeys,
  speakeasyOtherLanguageBlocks,
  speakeasyStyleKeyReason,
} from '../constants/speakeasy-gen-keys.constant.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { ISpeakeasyGenContext } from '../interfaces/i-speakeasy-gen-context.js';
import type { ISpeakeasyGenKey } from '../interfaces/i-speakeasy-gen-key.js';
import type { ISpeakeasyGenMapping } from '../interfaces/i-speakeasy-gen-mapping.js';
import type { ISpeakeasyGenMappingRequest } from '../interfaces/i-speakeasy-gen-mapping-request.js';
import type { SpeakeasyFindingService } from './speakeasy-finding.service.js';

/** Maps one key's value to the config it sets; empty when the value sets nothing. */
type GenKeyHandler = (value: JsonValue, key: ISpeakeasyGenKey) => readonly IConfigFragment[];

/** The `gen.yaml` top-level keys with their own rows: `generation` and the language block. */
const generationKey = 'generation';
/** The language block of a CLI, and its two keys with rows of their own. */
const cliKind = 'cli';
const distributionKey = 'distribution';
const homebrewChannel = 'homebrew';
/** The GitHub repository URL forms: `https://github.com/<owner>/<repo>[.git]` and `git@github.com:<owner>/<repo>.git`. */
const githubRepository = /^(?:https?:\/\/|git@)github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/;

/**
 * Maps a Speakeasy `gen.yaml` to stainlex.yml keys (M19 plan task 1519; from Speakeasy §2 "Maps
 * directly" and "Cannot map"; the `cli:` rows from M10 design §7).
 *
 * @remarks
 * - Every leaf of `generation` and of the target's language block is mapped, reported as
 *   `Import/NoEquivalent` (a style key, a `fixes` or `fixFlags` flag, a build hook), or reported as
 *   `Import/NotImported` (`persistentEdits`, `management`, `features`). None is carried as a key
 *   stainlex does not know (P1).
 * - `generation.mockServer.disabled: true` and `generation.tests.generateTests: false` both become
 *   `settings.disable_mock_tests`, because `settings.disable_tests` is its deprecated spelling.
 * - `<lang>.packageName` is `targets.<lang>.package_name`, except for Go and the CLI, where Speakeasy's
 *   value is a Go module path: `targets.go.module_path` and `targets.cli.options.go_module_path_override`.
 *   UNCONFIRMED for Go: the CLI row is M10 design §7; the Go row follows it, since the field is the
 *   same.
 * - `cli.distribution` is one row per release channel: a Homebrew tap that is switched on is
 *   `targets.cli.publish.homebrew.tap_repo`, and every other channel is reported.
 */
export class SpeakeasyGenMappingService {
  private readonly generationHandlers = new Map<string, GenKeyHandler>([
    [
      'sdkClassName',
      (value): readonly IConfigFragment[] =>
        this.set(['client_settings', 'default_client_name'], value),
    ],
    ['repoUrl', (value, key): readonly IConfigFragment[] => this.mapRepositoryUrl(value, key)],
    [
      'mockServer.disabled',
      (value): readonly IConfigFragment[] => this.disableMockTests(value === true),
    ],
    [
      'tests.generateTests',
      (value): readonly IConfigFragment[] => this.disableMockTests(value === false),
    ],
    [
      'versioningStrategy',
      (value, key): readonly IConfigFragment[] => this.mapVersioningStrategy(value, key),
    ],
  ]);

  private readonly blockHandlers = new Map<string, GenKeyHandler>([
    ['packageName', (value, key): readonly IConfigFragment[] => this.mapPackageName(value, key)],
    [
      'envVarPrefix',
      (value): readonly IConfigFragment[] =>
        this.set(['client_settings', 'default_env_prefix'], value),
    ],
    [
      'cliName',
      (value): readonly IConfigFragment[] => this.set(['targets', 'cli', 'binary_name'], value),
    ],
    ['generateRelease', (_, key): readonly IConfigFragment[] => this.reportGenerateRelease(key)],
    ['version', (): readonly IConfigFragment[] => []],
  ]);

  /**
   * @param speakeasyFindingService - raises the `Import/*` findings.
   */
  public constructor(private readonly speakeasyFindingService: SpeakeasyFindingService) {}

  /**
   * Maps one `gen.yaml`.
   *
   * @param request - the file, the target's language and the lock's repository URL.
   * @param collector - receives a finding for every key that cannot map.
   * @returns the fragments, and the language block's version.
   */
  public map(
    request: ISpeakeasyGenMappingRequest,
    collector: DiagnosticCollector,
  ): ISpeakeasyGenMapping {
    const { gen, targetKind } = request;
    const base = { targetKind, file: gen.file, lockRepoUrl: request.lockRepoUrl, collector };
    const generation = isJsonObject(gen.root[generationKey]) ? gen.root[generationKey] : {};
    const block = isJsonObject(gen.root[targetKind]) ? gen.root[targetKind] : {};
    const fragments: IConfigFragment[] = [
      ...this.mapLeaves(generation, [generationKey], this.generationHandlers, base),
      ...(targetKind === cliKind
        ? this.mapCliBlock(block, base)
        : this.mapLeaves(block, [targetKind], this.blockHandlers, base)),
    ];
    if (!Object.hasOwn(generation, 'repoUrl') && request.lockRepoUrl !== null) {
      fragments.push(
        ...this.mapRepositoryUrl(null, { ...base, segments: [generationKey, 'repoUrl'] }),
      );
    }
    this.reportOtherBlocks(gen.root, targetKind, base);
    return {
      fragments,
      blockVersion: typeof block.version === 'string' ? block.version : null,
    };
  }

  /** Maps each leaf of a block by its handler, or reports it. */
  private mapLeaves(
    block: IJsonObject,
    prefix: readonly string[],
    handlers: ReadonlyMap<string, GenKeyHandler>,
    base: ISpeakeasyGenContext,
  ): readonly IConfigFragment[] {
    return this.listLeaves(block, []).flatMap(([path, value]) => {
      const key: ISpeakeasyGenKey = { ...base, segments: [...prefix, ...path] };
      const handler = handlers.get(path.join('.'));
      if (handler !== undefined) {
        return handler(value, key);
      }
      this.reportUnmapped(key);
      return [];
    });
  }

  /** The leaves of a mapping with their key paths, in file order; an array or empty mapping is a leaf. */
  private listLeaves(
    value: IJsonObject,
    path: readonly string[],
  ): ReadonlyArray<readonly [readonly string[], JsonValue]> {
    return Object.entries(value).flatMap(([name, child]) =>
      isJsonObject(child) && Object.keys(child).length > 0
        ? this.listLeaves(child, [...path, name])
        : [[[...path, name], child] as const],
    );
  }

  /** `NoEquivalent` for a key with no mapping, or `NotImported` for Speakeasy-maintained state. */
  private reportUnmapped(key: ISpeakeasyGenKey): void {
    const [, ...rest] = key.segments;
    if (speakeasyNotImportedGenerationKeys.includes(rest[0] ?? '')) {
      this.speakeasyFindingService.notImported(
        key.file,
        key.segments,
        {
          why: 'Speakeasy-maintained state; the baseline for adopting custom code is read from git',
          fix: nothingToDo,
        },
        key.collector,
      );
      return;
    }
    const decided = speakeasyKeyReasons.find(({ segment }) => key.segments.includes(segment));
    this.speakeasyFindingService.noEquivalent(
      key.file,
      key.segments,
      decided?.reason ?? speakeasyStyleKeyReason,
      key.collector,
    );
  }

  /** Reports the top-level blocks the import does not read for this target. */
  private reportOtherBlocks(
    root: IJsonObject,
    targetKind: string,
    base: ISpeakeasyGenContext,
  ): void {
    for (const name of Object.keys(root)) {
      if (name === generationKey || name === targetKind || name === 'configVersion') {
        continue;
      }
      const why = speakeasyOtherLanguageBlocks.includes(name)
        ? `the ${name} block belongs to a target stainlex has no writer for`
        : 'Speakeasy-maintained state, or a block for another target';
      this.speakeasyFindingService.notImported(
        base.file,
        [name],
        {
          why,
          fix: 'Nothing to do; import that target on its own with `--api` if stainlex supports it.',
        },
        base.collector,
      );
    }
  }

  /** A fragment that sets one key to the value. */
  private set(keyPath: readonly string[], value: JsonValue): readonly IConfigFragment[] {
    return [{ keyPath, value }];
  }

  /** `settings.disable_mock_tests: true` when the condition holds. */
  private disableMockTests(isDisabled: boolean): readonly IConfigFragment[] {
    return isDisabled ? this.set(['settings', 'disable_mock_tests'], true) : [];
  }

  /** `generation.repoUrl`, or the lock's, as `targets.<t>.production_repo` (`owner/repo`). */
  private mapRepositoryUrl(
    value: JsonValue | null,
    key: ISpeakeasyGenKey,
  ): readonly IConfigFragment[] {
    const url = typeof value === 'string' ? value : key.lockRepoUrl;
    const match = url === null ? null : githubRepository.exec(url);
    if (match === null) {
      const isFromLock = typeof value !== 'string';
      this.speakeasyFindingService.partialMapping(
        isFromLock ? null : key.file,
        isFromLock ? [] : key.segments,
        `The repository URL${isFromLock ? ' (gen.lock management.repoURL)' : ''} is not a GitHub URL, so targets.${key.targetKind}.production_repo is not set.`,
        key.collector,
      );
      return [];
    }
    return this.set(['targets', key.targetKind, 'production_repo'], `${match[1]}/${match[2]}`);
  }

  /** `manual` versioning is reported: stainlex bumps from Conventional Commits. */
  private mapVersioningStrategy(
    value: JsonValue,
    key: ISpeakeasyGenKey,
  ): readonly IConfigFragment[] {
    if (value === 'manual') {
      this.speakeasyFindingService.noEquivalent(
        key.file,
        key.segments,
        'stainlex bumps the version from Conventional Commits, so a manual strategy has no equivalent',
        key.collector,
      );
    }
    return [];
  }

  /** `packageName` as the package name, or the Go module path for Go and the CLI. */
  private mapPackageName(value: JsonValue, key: ISpeakeasyGenKey): readonly IConfigFragment[] {
    if (key.targetKind === cliKind) {
      return this.set(['targets', 'cli', 'options', 'go_module_path_override'], value);
    }
    if (key.targetKind === 'go') {
      // Speakeasy's Go packageName is a module path. `targets.go.module_path` is shown only on
      // Stainless's Go docs page and is not defined (config-reference-targets.md:224), so the
      // documented override is used, as for the CLI (config-reference-targets.md:119).
      return this.set(['targets', 'go', 'options', 'go_module_path_override'], value);
    }
    return this.set(['targets', key.targetKind, 'package_name'], value);
  }

  /** The `cli` block: its settings and release channels, and what changes for the CLI's users. */
  private mapCliBlock(block: IJsonObject, base: ISpeakeasyGenContext): readonly IConfigFragment[] {
    const { [distributionKey]: distribution = {}, ...settings } = block;
    this.speakeasyFindingService.noEquivalent(
      base.file,
      [cliKind],
      speakeasyCliCommandChange,
      base.collector,
    );
    return [
      ...this.mapLeaves(settings, [cliKind], this.blockHandlers, base),
      ...(isJsonObject(distribution) ? this.mapCliDistribution(distribution, base) : []),
    ];
  }

  /** `cli.distribution`: the Homebrew tap, and a finding for every other channel. */
  private mapCliDistribution(
    distribution: IJsonObject,
    base: ISpeakeasyGenContext,
  ): readonly IConfigFragment[] {
    return Object.entries(distribution).flatMap(([channel, value]) => {
      const settings = isJsonObject(value) ? value : {};
      const segments = [cliKind, distributionKey, channel];
      if (settings.enabled !== true) {
        this.speakeasyFindingService.notImported(
          base.file,
          segments,
          { why: 'this release channel is switched off', fix: nothingToDo },
          base.collector,
        );
        return [];
      }
      if (channel === homebrewChannel && typeof settings.tap === 'string' && settings.tap !== '') {
        return this.set(['targets', cliKind, 'publish', homebrewChannel, 'tap_repo'], settings.tap);
      }
      this.speakeasyFindingService.noEquivalent(
        base.file,
        segments,
        speakeasyCliChannelReasons[channel] ?? 'this release channel has no usable setting',
        base.collector,
      );
      return [];
    });
  }

  /** `cli.generateRelease`: release files are always written, so there is nothing to set. */
  private reportGenerateRelease(key: ISpeakeasyGenKey): readonly IConfigFragment[] {
    this.speakeasyFindingService.notImported(
      key.file,
      key.segments,
      { why: 'stainlex always writes the release files', fix: nothingToDo },
      key.collector,
    );
    return [];
  }
}
