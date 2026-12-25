import type { JsonValue } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import { fernAnnotationSources } from '../constants/fern-annotation-rules.constant.js';
import type { IAnnotationRule } from '../interfaces/i-annotation-rule.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { IFernAnnotationRulesParts } from '../interfaces/i-fern-annotation-rules-parts.js';
import type { IFernAnnotationSource } from '../interfaces/i-fern-annotation-source.js';

/** How one converter reads a value; each row of `fernAnnotationSources` is served by one. */
type FernConverter = (
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
) => readonly IConfigFragment[];

/** One converter, under the `<placement>:<extension>` key of the row it serves. */
type FernConverterEntry = readonly [key: string, converter: FernConverter];

type ReportKind = 'noEquivalent' | 'notImported';

/**
 * The Fern importer's annotation rule table (M19 task 1518, from-fern �2): one `IAnnotationRule`
 * per row of `fernAnnotationSources`, which the annotation engine (task 1514) runs in one walk.
 *
 * @remarks
 * - A rule writes only a documented key; what cannot map is an `Import/*` finding and no key (P1).
 *   Operation rules fill the engine's slots (`$resource`, `$method_name`, `$method.<setting>`).
 * - Value shapes are the ones the cited Fern pages show. The MCP rows read a string
 *   (UNCONFIRMED: Fern's quickstart names the extensions but shows no value).
 * - Per-operation findings point at the operation's pointer, not a file line: the spec is read as
 *   data and never edited.
 */
export class FernAnnotationRulesService {
  /** The rules, in table order, for `IAnnotationConversionRequest.rules`. */
  public readonly rules: readonly IAnnotationRule[];

  private readonly converters: ReadonlyMap<string, FernConverter>;

  /**
   * @param parts - the finding service and the converters of the operation, client and pagination rows.
   */
  public constructor(private readonly parts: IFernAnnotationRulesParts) {
    this.converters = new Map([
      ...this.listOperationConverters(),
      ...this.listClientConverters(),
      ...this.listReportConverters(),
    ]);
    this.rules = fernAnnotationSources.map((source) => this.toRule(source));
  }

  /** One table row as the engine's rule, with its converter. */
  private toRule(source: IFernAnnotationSource): IAnnotationRule {
    const converter = this.converters.get(`${source.placement}:${source.extensionName}`);
    if (converter === undefined) {
      throw new Error(`No converter for ${source.extensionName} on ${source.placement}`);
    }
    return {
      extensionName: source.extensionName,
      placement: source.placement,
      configKeys: source.configKeys,
      convert: converter,
    };
  }

  /** The converters of the rows on an operation. */
  private listOperationConverters(): readonly FernConverterEntry[] {
    const { operationRuleService, paginationRuleService } = this.parts;
    return [
      ['operation:x-fern-sdk-group-name', this.fillSlot('$resource')],
      ['operation:x-fern-sdk-method-name', this.fillSlot('$method_name')],
      ['operation:x-fern-pagination', paginationRuleService.convert.bind(paginationRuleService)],
      [
        'operation:x-fern-streaming',
        operationRuleService.convertStreaming.bind(operationRuleService),
      ],
      ['operation:x-fern-ignore', operationRuleService.convertIgnore.bind(operationRuleService)],
      ['operation:x-fern-retries', operationRuleService.convertRetries.bind(operationRuleService)],
      [
        'operation:x-fern-availability',
        operationRuleService.convertAvailability.bind(operationRuleService),
      ],
      [
        'operation:x-fern-examples',
        operationRuleService.convertExamples.bind(operationRuleService),
      ],
      ['operation:x-fern-mcp-name', operationRuleService.convertMcpName.bind(operationRuleService)],
      [
        'operation:x-fern-mcp-description',
        operationRuleService.convertMcpDescription.bind(operationRuleService),
      ],
    ];
  }

  /** The converters of the rows on the document that write client settings. */
  private listClientConverters(): readonly FernConverterEntry[] {
    const { clientRuleService } = this.parts;
    return [
      [
        'document:x-fern-global-headers',
        clientRuleService.convertGlobalHeaders.bind(clientRuleService),
      ],
      [
        'document:x-fern-idempotency-headers',
        clientRuleService.convertIdempotencyHeaders.bind(clientRuleService),
      ],
      [
        'document:x-fern-sdk-variables',
        clientRuleService.convertSdkVariables.bind(clientRuleService),
      ],
    ];
  }

  /** The rows with no key: each occurrence is one finding. */
  private listReportConverters(): readonly FernConverterEntry[] {
    return [
      this.report(
        'schema',
        'x-fern-ignore',
        'noEquivalent',
        'on a schema has no key; remove the schema with an `openapi.transforms` `remove`',
      ),
      this.report(
        'parameter',
        'x-fern-ignore',
        'noEquivalent',
        'on a parameter has no key; remove it with an `openapi.transforms` `remove`',
      ),
      this.report(
        'schema',
        'x-fern-type-name',
        'noEquivalent',
        'names an inline schema, which stainlex names from its place; name the model with `resources.*.models`',
      ),
      this.report(
        'parameter',
        'x-fern-parameter-name',
        'noEquivalent',
        'renames a parameter in the SDK; stainlex has no per-parameter rename key',
      ),
      this.report(
        'operation',
        'x-fern-deprecation',
        'notImported',
        'adds an announcement date, a sunset date and a successor to the deprecation notice, which stainlex does not carry',
      ),
      this.report(
        'operation',
        'x-fern-audiences',
        'noEquivalent',
        'filters endpoints by audience, and stainlex has no audience filter; remove them with `openapi.transforms`',
      ),
      this.report(
        'operation',
        'x-fern-webhook',
        'noEquivalent',
        'defines a webhook; stainlex models webhooks as `webhook_unwrap` methods (UNCONFIRMED parity)',
      ),
      this.report(
        'operation',
        'x-fern-explorer',
        'notImported',
        'controls the Fern API Explorer, which is docs only',
      ),
    ];
  }

  /** A converter that writes the value to a slot of the operation's method. */
  private fillSlot(slot: string): FernConverter {
    return (value): readonly IConfigFragment[] => [{ keyPath: [slot], value }];
  }

  /** A row that only reports, as one finding per occurrence. */
  private report(
    placement: string,
    extension: string,
    kind: ReportKind,
    why: string,
  ): FernConverterEntry {
    return [
      `${placement}:${extension}`,
      (_value, pointer, collector): readonly IConfigFragment[] => {
        this.parts.findingService[kind](
          `\`${extension}\` ${why}`,
          { extension, pointer },
          collector,
        );
        return [];
      },
    ];
  }
}
