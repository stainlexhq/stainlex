import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { FernAnnotationFindingService } from './fern-annotation-finding.service.js';

const globalHeadersExtension = 'x-fern-global-headers';
const idempotencyExtension = 'x-fern-idempotency-headers';

/**
 * The Fern rules that write the client's settings (M19 task 1518, from-fern §2): global headers,
 * the idempotency header and SDK variables.
 *
 * @remarks
 * Each global header and each SDK variable is a string client option, named in snake_case as every
 * option is. One idempotency header is expressible, so the others are reported (P1).
 */
export class FernClientRuleService {
  public constructor(private readonly findingService: FernAnnotationFindingService) {}

  /** `x-fern-global-headers`: each header is a string client option sent in that header. */
  public convertGlobalHeaders(
    value: JsonValue,
    pointer: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const entries = isJsonArray(value) ? value : [];
    return entries.flatMap((entry) => {
      const header = isJsonObject(entry) ? entry.header : undefined;
      if (!isJsonObject(entry) || typeof header !== 'string') {
        this.findingService.noEquivalent(
          'A `x-fern-global-headers` entry names no `header`, so it is not imported',
          { extension: globalHeadersExtension, pointer },
          collector,
        );
        return [];
      }
      const name = typeof entry.name === 'string' ? entry.name : header;
      const option: IJsonObject = {
        type: 'string',
        send_in_header: header,
        ...(entry.optional === true ? { nullable: true } : {}),
        ...(typeof entry['x-fern-default'] === 'string'
          ? { default: entry['x-fern-default'] }
          : {}),
      };
      return [{ keyPath: ['client_settings', 'opts', this.toSnakeCase(name)], value: option }];
    });
  }

  /** `x-fern-idempotency-headers`: only the first header is kept; the rest are reported. */
  public convertIdempotencyHeaders(
    value: JsonValue,
    pointer: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const entries = isJsonArray(value) ? value : [];
    const headers = entries.flatMap((entry) =>
      isJsonObject(entry) && typeof entry.header === 'string' ? [entry.header] : [],
    );
    const [first, ...others] = headers;
    if (others.length > 0) {
      this.findingService.partialMapping(
        `Only \`${first ?? ''}\` is kept; \`${others.join('`, `')}\` cannot be set (one idempotency header is expressible)`,
        { extension: idempotencyExtension, pointer },
        collector,
      );
    }
    return first === undefined
      ? []
      : [{ keyPath: ['client_settings', 'idempotency'], value: { header: first } }];
  }

  /** `x-fern-sdk-variables`: each variable is a string client option that fills the path parameter of that name. */
  public convertSdkVariables(value: JsonValue): readonly IConfigFragment[] {
    if (!isJsonObject(value)) {
      return [];
    }
    return Object.keys(value).map((name) => {
      const variable = value[name];
      const settings = isJsonObject(variable) ? variable : {};
      const option: IJsonObject = {
        type: 'string',
        ...(typeof settings.description === 'string' ? { description: settings.description } : {}),
        ...(typeof settings['x-fern-env'] === 'string' ? { read_env: settings['x-fern-env'] } : {}),
        send_as_path_param: name,
      };
      return { keyPath: ['client_settings', 'opts', this.toSnakeCase(name)], value: option };
    });
  }

  /** `warehouseId` and `X-API-Version` as the snake_case option names client settings use. */
  private toSnakeCase(name: string): string {
    return name
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .toLowerCase();
  }
}
