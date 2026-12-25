import { keyOwnership, KeyOwnershipRegistryService, KeyPathService } from '@stainlex/config';
import { cliResultSchemaVersion, type IStainlexCore, MigrationKeyStatus } from '@stainlex/core';
import { diagnosticCatalogue } from '@stainlex/diagnostics';
import type { Command } from 'commander';

import { ExplainSubjectKind } from '../enums/explain-subject-kind.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { ExplainSubjectNotFoundException } from '../exceptions/explain-subject-not-found.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IConfigKeyExplanation } from '../interfaces/i-config-key-explanation.js';
import type { IDiagnosticExplanation } from '../interfaces/i-diagnostic-explanation.js';
import type { IExplainJsonReport } from '../interfaces/i-explain-json-report.js';
import { ConfigSchemaPathService } from './config-schema-path.service.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/** What tells a diagnostic code (`Config/UndocumentedKey`) from a config key, which never has one. */
const codeSeparator = '/';

/**
 * Adds `stainlex explain <subject>` to the program: what a diagnostic code means, or how stainlex reads a config key
 * (M11 design v2 §5.2, D214).
 *
 * @remarks
 * Everything it prints comes from the registries a build judges by: the diagnostic catalogue, the migrate
 * classification and the bundled config schema. It reads no file and no network.
 */
export class ExplainCommandService {
  private readonly configSchemaPathService: ConfigSchemaPathService;

  private readonly keyOwnershipRegistryService: KeyOwnershipRegistryService;

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {
    const keyPathService = new KeyPathService();
    this.configSchemaPathService = new ConfigSchemaPathService(keyPathService);
    this.keyOwnershipRegistryService = new KeyOwnershipRegistryService(
      keyOwnership,
      keyPathService,
    );
  }

  /**
   * Adds the command.
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run whose pipeline classifies a key and holds the config schema.
   */
  register(program: Command, commandRun: ICommandRun): void {
    program
      .command('explain')
      .summary('Explain a diagnostic code or a config key.')
      .description(
        'Explains one diagnostic code or one config key. For a code it prints the severities, the feature that raises it and what it means. For a key it prints whether stainlex honours it, what it is read as, and its part of the config schema. Use it when a diagnostic names a code you do not know, or before you add a key to the config.',
      )
      .argument(
        '<subject>',
        'a diagnostic code, which has a slash (Config/UndocumentedKey), or a config key path (targets.typescript.package_name, resources.*.methods)',
      )
      .action((subject: string, _options, command: Command) => {
        const report = this.explain(commandRun.stainlexCore, subject);
        const { format } = command.optsWithGlobals<ICliOptions>();
        const text =
          format === OutputFormat.json ? JSON.stringify(report, null, 2) : this.renderText(report);
        this.diagnosticsReporterService.writeOut(`${text}\n`);
      });
  }

  /**
   * Explains one subject.
   *
   * @throws ExplainSubjectNotFoundException when nothing has that name.
   */
  private explain(stainlexCore: IStainlexCore, subject: string): IExplainJsonReport {
    const isCode = subject.includes(codeSeparator);
    const diagnostic = isCode ? this.explainDiagnosticCode(subject) : null;
    const configKey = isCode ? null : this.explainConfigKey(stainlexCore, subject);
    if (diagnostic === null && configKey === null) {
      const codes = diagnosticCatalogue.map((definition) => definition.code);
      throw new ExplainSubjectNotFoundException(
        subject,
        this.keyOwnershipRegistryService.findNearestName(subject, codes),
        this.keyOwnershipRegistryService.nearestDocumentedKey(subject),
      );
    }
    return {
      schemaVersion: cliResultSchemaVersion,
      subject,
      kind: isCode ? ExplainSubjectKind.diagnosticCode : ExplainSubjectKind.configKey,
      diagnostic,
      configKey,
    };
  }

  /**
   * The catalogue's entry for a code, or `null` when it has none.
   */
  private explainDiagnosticCode(code: string): IDiagnosticExplanation | null {
    const definition = diagnosticCatalogue.find((candidate) => candidate.code === code);
    if (definition === undefined) {
      return null;
    }
    const { allowedSeverities, owner, meaning } = definition;
    return { code, allowedSeverities, owner, meaning };
  }

  /**
   * A key's classification with its schema, or `null` when neither the classification nor the schema knows it. A blank
   * subject is no key, though the config itself is what an empty path names.
   */
  private explainConfigKey(
    stainlexCore: IStainlexCore,
    keyPath: string,
  ): IConfigKeyExplanation | null {
    if (keyPath.trim() === '') {
      return null;
    }
    const classification = stainlexCore.describeConfigKey(keyPath);
    const { configSchema } = stainlexCore;
    const schema = this.configSchemaPathService.resolveSubtree(configSchema, keyPath);
    if (classification.status === MigrationKeyStatus.undocumented && schema === null) {
      return null;
    }
    return {
      ...classification,
      description: this.configSchemaPathService.resolveDescription(configSchema, keyPath),
      schema,
    };
  }

  /**
   * The report as `--format pretty` prints it: the subject, its known facts and its text.
   */
  private renderText(report: IExplainJsonReport): string {
    const { subject, diagnostic, configKey } = report;
    return [
      subject,
      ...(diagnostic === null ? [] : this.renderDiagnostic(diagnostic)),
      ...(configKey === null ? [] : this.renderConfigKey(configKey)),
    ].join('\n');
  }

  /**
   * A diagnostic code's lines.
   */
  private renderDiagnostic(diagnostic: IDiagnosticExplanation): readonly string[] {
    return [
      `Severities: ${diagnostic.allowedSeverities.join(', ')}`,
      `Owner: ${diagnostic.owner}`,
      '',
      diagnostic.meaning,
    ];
  }

  /**
   * A config key's lines, leaving out each fact that is `null`.
   */
  private renderConfigKey(configKey: IConfigKeyExplanation): readonly string[] {
    const { status, replacement, owner, diagnosticCode, description, schema } = configKey;
    return [
      `Status: ${status}`,
      ...(replacement === null ? [] : [`Read as: ${replacement}`]),
      ...(owner === null ? [] : [`Owner: ${owner}`]),
      ...(diagnosticCode === null ? [] : [`Raises: ${diagnosticCode}`]),
      ...(description === null ? [] : ['', description]),
      ...(schema === null ? [] : ['', 'Schema:', JSON.stringify(schema, null, 2)]),
    ];
  }
}
