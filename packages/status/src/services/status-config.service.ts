import type { IJsonObject } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { CheckFileDiagnosticService } from '@stainlex/monitor';
import {
  type IParsedYaml,
  type YamlSourceService,
  YamlSyntaxException,
} from '@stainlex/source-positions';

import { StatusConfigPart } from '../enums/status-config-part.enum.js';
import type { IPublishAddressRead } from '../interfaces/i-publish-address-read.js';
import type { IStatusConfigFault } from '../interfaces/i-status-config-fault.js';
import type { IStatusConfigFile } from '../interfaces/i-status-config-file.js';
import type { IStatusConfigLoad } from '../interfaces/i-status-config-load.js';
import type { IStatusConfigSource } from '../interfaces/i-status-config-source.js';
import type { StatusConfigFaultService } from './status-config-fault.service.js';
import type { StatusConfigPartsService } from './status-config-parts.service.js';

/** `publishTo` at the start of a line, where only a setting of the file's root can be. */
const publishToLinePattern = /^publishTo\s*:/;

/**
 * Reads `status.yml` (F50, design appendix §B): the whole of it for the server, or `publishTo` alone for a command that
 * writes without the admin.
 */
export class StatusConfigService {
  /**
   * @param yamlSourceService - parses the file and keeps the place of every setting.
   * @param diagnosticService - finds a setting's line and builds the diagnostics.
   * @param faultService - finds what is wrong.
   * @param partsService - says what a fault switches off, and builds the settings from the rest.
   */
  constructor(
    private readonly yamlSourceService: YamlSourceService,
    private readonly diagnosticService: CheckFileDiagnosticService,
    private readonly faultService: StatusConfigFaultService,
    private readonly partsService: StatusConfigPartsService,
  ) {}

  /**
   * Loads the whole file for the server.
   *
   * @param source - the file, the folder that relative stores are in, and the environment.
   * @returns the parts that are right, the parts that are off, and every fault. A file that is not YAML leaves only
   *   `publishTo` on, when that can still be read.
   */
  load(source: IStatusConfigSource): IStatusConfigLoad {
    const positions = this.parse(source);
    if ('code' in positions) {
      return this.toUnreadableLoad(source, positions);
    }
    const document = this.faultService.toDocument(positions.data);
    const faults = [
      ...this.faultService.listFormFaults(positions),
      ...this.partsService.listUnmetNeeds(document),
      ...this.faultService.listSecretFaults(document, source.environment),
    ];
    faults.push(
      ...this.faultService.listSeparationFaults(
        this.partsService.removeOffParts(document, faults),
        source.directory,
      ),
    );
    const offParts = new Set(
      faults
        .flatMap(({ segments }) => this.partsService.listOffParts(document, segments))
        .map(({ part }) => part),
    );
    return {
      config: this.partsService.buildConfig(document, faults, source.environment),
      offParts: Object.values(StatusConfigPart).filter((part) => offParts.has(part)),
      diagnostics: faults.map((fault) =>
        this.toDiagnostic(source.path, positions, document, fault),
      ),
    };
  }

  /**
   * Reads `publishTo` and minds no other setting, so that nothing unrelated can stop an incident from being published
   * without the admin (design part 1 §5.4). It takes no environment, since it needs no secret of the file.
   *
   * @param file - the file.
   * @returns the store, whatever else is wrong; when the rest is not even YAML, from the one line that starts with
   *   `publishTo`. Else `null` with the faults of `publishTo`, or with the YAML error when no such line can be read.
   */
  readPublishTo(file: IStatusConfigFile): IPublishAddressRead {
    const positions = this.parse(file);
    if (!('code' in positions)) {
      return this.toPublishAddress(file.path, positions);
    }
    const line = this.isolatePublishToLine(file);
    const linePositions = line === null ? positions : this.parse(line);
    return 'code' in linePositions
      ? { publishTo: null, diagnostics: [positions] }
      : this.toPublishAddress(file.path, linePositions);
  }

  /** The public store of a parsed file, or the faults that concern it. */
  private toPublishAddress(path: string, positions: IParsedYaml): IPublishAddressRead {
    const document = this.faultService.toDocument(positions.data);
    const faults = this.faultService
      .listFormFaults(positions)
      .filter(({ segments }) =>
        this.partsService
          .listOffParts(document, segments)
          .some(({ part }) => part === StatusConfigPart.publishing),
      );
    const { publishTo } = document;
    return {
      publishTo: faults.length === 0 && typeof publishTo === 'string' ? publishTo : null,
      diagnostics: faults.map((fault) => this.toDiagnostic(path, positions, document, fault)),
    };
  }

  /**
   * Cuts a file that is not YAML down to its `publishTo` line, at its own line number.
   *
   * @returns the cut file, or `null` when no line or more than one starts with `publishTo`: a guess between two stores
   *   could publish to the wrong one.
   */
  private isolatePublishToLine(file: IStatusConfigFile): IStatusConfigFile | null {
    const lines = new TextDecoder().decode(file.bytes).split(/\r?\n/);
    const isPublishToLine = (line: string): boolean => publishToLinePattern.test(line);
    if (lines.filter(isPublishToLine).length !== 1) {
      return null;
    }
    const index = lines.findIndex(isPublishToLine);
    return {
      path: file.path,
      bytes: new TextEncoder().encode(`${'\n'.repeat(index)}${lines[index] ?? ''}\n`),
    };
  }

  /** What is left of a file that is not YAML. */
  private toUnreadableLoad(
    source: IStatusConfigSource,
    syntaxError: IDiagnostic,
  ): IStatusConfigLoad {
    const { publishTo } = this.readPublishTo(source);
    return {
      config: publishTo === null ? { trustedProxies: 0 } : { trustedProxies: 0, publishTo },
      offParts: Object.values(StatusConfigPart).filter(
        (part) => part !== StatusConfigPart.publishing || publishTo === null,
      ),
      diagnostics: [syntaxError],
    };
  }

  /** Parses a file, or gives the `Status/ConfigInvalid` Error that says where it is not YAML. */
  private parse(file: IStatusConfigFile): IParsedYaml | IDiagnostic {
    try {
      return this.yamlSourceService.parse(file.path, file.bytes);
    } catch (error) {
      if (!(error instanceof YamlSyntaxException)) {
        throw error;
      }
      return this.diagnosticService.build(
        'Status/ConfigInvalid',
        DiagnosticSeverity.error,
        `The file is not well-formed YAML: ${error.reason}.`,
        { ...error.position, keyPath: '' },
      );
    }
  }

  /** The diagnostic of one fault: the setting, what is wrong, what is off because of it and what to do. */
  private toDiagnostic(
    path: string,
    positions: IParsedYaml,
    document: IJsonObject,
    { code, segments, problem, remedy }: IStatusConfigFault,
  ): IDiagnostic {
    const labels = this.partsService
      .listOffParts(document, segments)
      .map(({ label }) => label)
      .join(', ');
    const effect = labels === '' ? '' : ` This switches off ${labels}, and nothing else.`;
    const name = segments.length === 0 ? 'The file' : segments.join('.');
    return this.diagnosticService.build(
      code,
      DiagnosticSeverity.error,
      `${name} ${problem}.${effect} ${remedy}`,
      this.diagnosticService.locate(path, positions, segments),
    );
  }
}
