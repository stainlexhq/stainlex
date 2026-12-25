import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  FixOperationKind,
  type IConfigLocation,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';

import type { IDeprecatedKey } from '../interfaces/i-deprecated-key.js';
import type { ConfigDiscoveryStep } from '../enums/config-discovery-step.enum.js';

/**
 * Builds and records the diagnostics F2 raises while it finds and reads the config and the
 * workspace file, so each code is declared with its severity in one place.
 *
 * @remarks
 * Every path in a message or a location is relative to the project root and POSIX, so output does
 * not depend on where the project sits on disk (P3). The caller relativises; this service writes
 * what it is given. Only `UserGeneratedFatalError` stops the run; the rest are findings.
 */
export class ConfigDiagnosticService {
  /**
   * Records a fatal finding and stops the run.
   *
   * @param collector - the run's collector.
   * @param location - where the finding points, or `null` for a finding about the whole file.
   * @param message - one sentence in the user's terms.
   * @throws PipelineStoppedException always, carrying the diagnostic it recorded.
   */
  raiseFatal(
    collector: DiagnosticCollector,
    location: IConfigLocation | null,
    message: string,
  ): never {
    const diagnostic = this.build(
      'UserGeneratedFatalError',
      DiagnosticSeverity.fatal,
      location,
      message,
    );
    collector.add(diagnostic);
    throw new PipelineStoppedException(diagnostic);
  }

  /**
   * Records that two workspace files sit in one directory and one of them was ignored.
   *
   * @param collector - the run's collector.
   * @param winnerPath - the `.stainlex/workspace.json` that is read, as a POSIX path.
   * @param shadowedPath - the `.stainless/workspace.json` that is not, as a POSIX path.
   */
  reportWorkspaceFileShadowed(
    collector: DiagnosticCollector,
    winnerPath: string,
    shadowedPath: string,
  ): void {
    collector.add({
      ...this.build(
        'Config/WorkspaceFileShadowed',
        DiagnosticSeverity.warning,
        null,
        `${winnerPath} and ${shadowedPath} both exist; only ${winnerPath} is read.`,
      ),
      fix: `Delete ${shadowedPath}, or merge it into ${winnerPath}.`,
    });
  }

  /**
   * Records `Migration/NotMigrated` at Fatal and stops the run: a Stainless config or workspace
   * file is found and there is no `stainlex.yml` (M19 design §2.2).
   *
   * @param collector - the run's collector.
   * @param stainlessFiles - the files the scan found, relative to the start directory, POSIX.
   * @param configFile - the one of them to pass to `--config`, or `null` when none is a config.
   * @throws PipelineStoppedException always, carrying the diagnostic it recorded.
   */
  raiseNotMigrated(
    collector: DiagnosticCollector,
    stainlessFiles: readonly string[],
    configFile: string | null,
  ): never {
    const diagnostic: IDiagnostic = {
      ...this.build(
        'Migration/NotMigrated',
        DiagnosticSeverity.fatal,
        null,
        `This project has Stainless files (${stainlessFiles.join(', ')}) and no stainlex.yml, so stainlex has no config to read.`,
      ),
      fix: this.describeMigrationFix(configFile ?? 'the config your workspace file names'),
      detail: stainlessFiles.join('\n'),
    };
    collector.add(diagnostic);
    throw new PipelineStoppedException(diagnostic);
  }

  /**
   * Records that `--config` or a workspace file points at a Stainless-named file. It is read as
   * asked, so this is a Warning and never a stop (M19 design §2.3).
   *
   * @param collector - the run's collector.
   * @param configFile - the pointed-at file, relative to the start directory, POSIX.
   */
  reportNotMigratedPointer(collector: DiagnosticCollector, configFile: string): void {
    collector.add({
      ...this.build(
        'Migration/NotMigrated',
        DiagnosticSeverity.warning,
        null,
        `${configFile} is a Stainless-named config. It is read as you asked, but stainlex.yml is the config now.`,
      ),
      fix: this.describeMigrationFix(configFile),
    });
  }

  /**
   * Records Stainless files still beside the config stainlex reads, which are never read.
   *
   * @param collector - the run's collector.
   * @param stainlessFiles - the leftover files, relative to the start directory, POSIX.
   */
  reportLeftoverStainlessFile(
    collector: DiagnosticCollector,
    stainlessFiles: readonly string[],
  ): void {
    collector.add({
      ...this.build(
        'Migration/LeftoverStainlessFile',
        DiagnosticSeverity.error,
        null,
        `${stainlessFiles.join(', ')} is still here, but stainlex.yml is the config and the Stainless file is ignored.`,
      ),
      fix: `Run \`stainlex init\` to finish the migration, or move any change you still need into stainlex.yml and \`git rm ${stainlessFiles.join(' ')}\`.`,
      detail: stainlessFiles.join('\n'),
    });
  }

  /**
   * Records the workspace file's `project` key, which names a hosted Stainless project.
   *
   * @param collector - the run's collector.
   * @param location - the `project` key.
   */
  reportHostedServiceKey(collector: DiagnosticCollector, location: IConfigLocation): void {
    collector.add(
      this.build(
        'Migration/HostedServiceKey',
        DiagnosticSeverity.note,
        location,
        'project names a hosted Stainless project; stainlex has no projects, so it is not used.',
      ),
    );
  }

  /**
   * Records `organization.upload_spec`, which in Stainless published the spec to Stainless storage
   * so CI could fetch it for the mock tests (F35, OD-52; key mapping, config).
   *
   * @param collector - the run's collector.
   * @param location - the `upload_spec` key.
   * @remarks
   * The key is still honoured, as "bundle the spec" (TS-12, P8): the Note states that local
   * meaning, whatever the value.
   */
  reportHostedSpecUpload(collector: DiagnosticCollector, location: IConfigLocation): void {
    collector.add(
      this.build(
        'Migration/HostedServiceKey',
        DiagnosticSeverity.note,
        location,
        'organization.upload_spec published the spec to Stainless storage for CI mock tests; stainlex uploads nothing and bundles the spec into the SDK as scripts/mock-spec.json, whatever the value.',
      ),
    );
  }

  /**
   * Records a `generator_version` in a workspace file stainlex does not read it from.
   *
   * @param collector - the run's collector.
   * @param location - the `generator_version` key.
   */
  reportMisplacedGeneratorVersion(collector: DiagnosticCollector, location: IConfigLocation): void {
    collector.add({
      ...this.build(
        'Config/UndocumentedKey',
        DiagnosticSeverity.warning,
        location,
        'generator_version is not a documented Stainless workspace key, and stainlex reads it only from .stainlex/workspace.json.',
      ),
      fix: 'Move it to .stainlex/workspace.json.',
    });
  }

  /**
   * Records which discovery step found the config file.
   *
   * @param collector - the run's collector.
   * @param step - the step that matched.
   * @param relativePath - the config file, relative to the project root, as a POSIX path.
   */
  reportDiscoveryStep(
    collector: DiagnosticCollector,
    step: ConfigDiscoveryStep,
    relativePath: string,
  ): void {
    collector.add(
      this.build(
        'Config/DiscoveryStep',
        DiagnosticSeverity.note,
        null,
        `The config file ${relativePath} was found by ${step}.`,
      ),
    );
  }

  /**
   * Records a deprecated key, naming the key that replaces it.
   *
   * @param collector - the run's collector.
   * @param location - the deprecated key in the file.
   * @param deprecatedKey - the rename.
   * @param isReplacementSet - whether the file also sets the replacement, in which case the
   *   deprecated key's value is not read at all, and the finding says so rather than letting it
   *   be dropped without a word (P1).
   */
  reportDeprecatedKey(
    collector: DiagnosticCollector,
    location: IConfigLocation,
    deprecatedKey: IDeprecatedKey,
    isReplacementSet: boolean,
  ): void {
    const { keyPath, replacement } = deprecatedKey;
    collector.add({
      ...this.build(
        'Config/Deprecated',
        DiagnosticSeverity.note,
        location,
        isReplacementSet
          ? `${keyPath} is deprecated and ignored, because ${replacement} is set.`
          : `${keyPath} is deprecated; use ${replacement}.`,
      ),
      fix: isReplacementSet
        ? `Move what ${keyPath} still needs into ${replacement}, then delete ${keyPath}.`
        : `Rename ${keyPath} to ${replacement}.`,
    });
  }

  /**
   * Records the deprecated `targets.node` target (F21, compatibility mode §5).
   *
   * @param collector - the run's collector.
   * @param location - the `targets.node` key.
   * @param isTypescriptSet - whether the file also sets `targets.typescript`.
   * @param droppedEdition - the `targets.node.edition` that is not carried to `targets.typescript`,
   *   or `null` when none is written or nothing is renamed. It is named in the Warning, because the
   *   renamed target resolves to the oldest `typescript` edition instead (P1: never dropped silently).
   * @remarks
   * Alone, `targets.node` is a Warning: it is read as `targets.typescript`. Beside
   * `targets.typescript` it is a Fatal, because stainlex cannot tell which block is meant, and
   * unlike a deprecated key neither may silently win. The Fatal is only recorded here: the build
   * stops on it before the SDK model (stage 7), after every other config finding is collected.
   */
  reportDeprecatedTarget(
    collector: DiagnosticCollector,
    location: IConfigLocation,
    isTypescriptSet: boolean,
    droppedEdition: string | null,
  ): void {
    if (isTypescriptSet) {
      collector.add({
        ...this.build(
          'Migration/DeprecatedTarget',
          DiagnosticSeverity.fatal,
          location,
          'targets.node and targets.typescript are both set, so stainlex cannot tell which one is meant.',
        ),
        fix: 'Move what targets.node still needs into targets.typescript, then delete targets.node.',
      });
      return;
    }
    const read = 'targets.node is deprecated; it is read as targets.typescript';
    collector.add({
      ...this.build(
        'Migration/DeprecatedTarget',
        DiagnosticSeverity.warning,
        location,
        droppedEdition === null ? `${read}.` : `${read}, without its edition ${droppedEdition}.`,
      ),
      fix:
        droppedEdition === null
          ? 'Rename targets.node to targets.typescript.'
          : 'Rename targets.node to targets.typescript and delete its edition.',
    });
  }

  /**
   * Records that a section the Stainless schema requires was left out and an empty one is used.
   *
   * @param collector - the run's collector.
   * @param location - the start of the file, where the section would sit.
   * @remarks
   * The fix is mechanical, so it carries a patch adding the section as an empty mapping.
   */
  reportDefaultApplied(collector: DiagnosticCollector, location: IConfigLocation): void {
    collector.add({
      ...this.build(
        'Config/DefaultApplied',
        DiagnosticSeverity.note,
        location,
        `${location.keyPath} is not set; an empty mapping is used.`,
      ),
      fix: `Add ${location.keyPath}: {} to state it explicitly.`,
      patch: {
        operations: [{ kind: FixOperationKind.set, keyPath: location.keyPath, value: {} }],
      },
    });
  }

  /**
   * Records a list-form `diagnostics.ignored` entry that gives no reason. The entry still applies.
   *
   * @param collector - the run's collector.
   * @param location - the entry.
   * @param code - the code the entry suppresses.
   */
  reportIgnoreWithoutReason(
    collector: DiagnosticCollector,
    location: IConfigLocation | null,
    code: string,
  ): void {
    collector.add({
      ...this.build(
        'Config/IgnoreWithoutReason',
        DiagnosticSeverity.warning,
        location,
        `The diagnostics.ignored entry for ${code} gives no reason.`,
      ),
      fix: 'Add a reason saying why the diagnostic is suppressed.',
    });
  }

  /**
   * Records a `diagnostics.ignored` entry for a code that is only ever Fatal. The entry is dropped.
   *
   * @param collector - the run's collector.
   * @param location - the code's key.
   * @param code - the Fatal code.
   * @remarks
   * The fix is mechanical, so it carries a patch removing the code's key, whatever it holds. With
   * no location there is no file to edit, so there is no patch.
   */
  reportFatalNotSuppressible(
    collector: DiagnosticCollector,
    location: IConfigLocation | null,
    code: string,
  ): void {
    collector.add({
      ...this.build(
        'Config/FatalNotSuppressible',
        DiagnosticSeverity.error,
        location,
        `${code} is a Fatal and cannot be suppressed, so its diagnostics.ignored entry is dropped.`,
      ),
      fix: `Remove ${code} from diagnostics.ignored.`,
      ...(location && {
        patch: {
          operations: [{ kind: FixOperationKind.remove, keyPath: location.keyPath, value: null }],
        },
      }),
    });
  }

  /** The one fix text of every `Migration/NotMigrated` finding: what to run, and the way to keep building. */
  private describeMigrationFix(configFile: string): string {
    return `Run \`stainlex init\` once in the project root: it writes stainlex.yml from your Stainless files and retires them, and git keeps the originals. To keep building until then, pass \`--config ${configFile}\` (in the GitHub Action, \`config_path: ${configFile}\`).`;
  }

  private build(
    code: string,
    severity: DiagnosticSeverity,
    config: IConfigLocation | null,
    message: string,
  ): IDiagnostic {
    return {
      code,
      severity,
      message,
      location: { spec: null, config, surface: null },
      target: null,
      fix: null,
    };
  }
}
