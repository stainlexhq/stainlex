import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import {
  fernBadgeAvailabilities,
  fernDeprecatedFallbackMessage,
} from '../constants/fern-annotation-rules.constant.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { FernAnnotationFindingService } from './fern-annotation-finding.service.js';

const streamCondition = /^\$request\.([A-Za-z0-9_-]+)$/;
const streamingDroppedKeys = ['terminator', 'resumable', 'response', 'response-stream'];
const exampleDroppedKeys = ['headers', 'response', 'code-samples'];

/**
 * The Fern rules that write one operation's settings (M19 task 1518, from-fern �2): streaming,
 * ignoring, retries, availability, examples and the MCP tool.
 *
 * @remarks
 * Operation rules fill the engine's `$method.<setting>` slots; the engine joins them into the
 * method the group and method name rules place. Whatever a value carries beyond a documented key
 * is reported, never written (P1).
 */
export class FernOperationRuleService {
  /**
   * @param findingService - raises the findings about Fern annotations.
   */
  public constructor(private readonly findingService: FernAnnotationFindingService) {}

  /** `x-fern-streaming`: `true` is JSON lines; an object is SSE or JSON switched by `stream-condition`. */
  public convertStreaming(
    value: JsonValue,
    pointer: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    if (value === true) {
      return [this.method('streaming', { type: 'jsonl', param_discriminator: null })];
    }
    if (!isJsonObject(value)) {
      return [];
    }
    const dropped = streamingDroppedKeys.filter((key) => Object.hasOwn(value, key));
    if (dropped.length > 0) {
      this.findingService.partialMapping(
        `\`x-fern-streaming\` keys ${dropped.map((key) => `\`${key}\``).join(', ')} have no streaming key and are not carried`,
        { extension: 'x-fern-streaming', pointer },
        collector,
      );
    }
    const condition = value['stream-condition'];
    const parameter = typeof condition === 'string' ? streamCondition.exec(condition) : null;
    return [
      this.method('streaming', {
        type: value.format === 'sse' ? 'sse' : 'jsonl',
        param_discriminator: parameter?.[1] ?? null,
      }),
    ];
  }

  /** `x-fern-ignore: true` on an operation leaves the endpoint out of the SDK (F6 `unspecified_endpoints`). */
  public convertIgnore(
    value: JsonValue,
    pointer: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const endpoint = this.toEndpoint(pointer);
    if (value !== true) {
      if (value !== false) {
        this.findingService.partialMapping(
          '`x-fern-ignore` is not `true` or `false`, so the endpoint is not left out',
          { extension: 'x-fern-ignore', pointer },
          collector,
        );
      }
      return [];
    }
    return endpoint === null ? [] : [{ keyPath: ['unspecified_endpoints'], value: [endpoint] }];
  }

  /** `x-fern-retries: {disabled: true}` sets the method's retries to 0. */
  public convertRetries(
    value: JsonValue,
    pointer: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    if (isJsonObject(value) && value.disabled === true) {
      return [this.method('default_request_options', { max_retries: 0 })];
    }
    this.findingService.partialMapping(
      '`x-fern-retries` without `disabled: true` has no retry key to write and is not carried',
      { extension: 'x-fern-retries', pointer },
      collector,
    );
    return [];
  }

  /** `deprecated` carries over, with its message; the other availabilities are docs badges. */
  public convertAvailability(
    value: JsonValue,
    pointer: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const status = isJsonObject(value) ? value.status : value;
    if (status === 'deprecated') {
      const message = isJsonObject(value) ? value.message : undefined;
      return [
        this.method(
          'deprecated',
          typeof message === 'string' ? message : fernDeprecatedFallbackMessage,
        ),
      ];
    }
    const isBadge = typeof status === 'string' && fernBadgeAvailabilities.includes(status);
    this.findingService[isBadge ? 'notImported' : 'partialMapping'](
      isBadge
        ? `The availability \`${String(status)}\` is a docs badge with no stainlex meaning`
        : 'The availability is not one Fern documents, so it is not carried',
      { extension: 'x-fern-availability', pointer },
      collector,
    );
    return [];
  }

  /** The first example becomes the README's default request; the rest, and what has no slot, are reported. */
  public convertExamples(
    value: JsonValue,
    pointer: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const examples = isJsonArray(value) ? value : [];
    const [first] = examples;
    const endpoint = this.toEndpoint(pointer);
    if (first === undefined || !isJsonObject(first) || endpoint === null) {
      return [];
    }
    const lost = [
      ...(examples.length > 1 ? [`${String(examples.length - 1)} further example(s)`] : []),
      ...exampleDroppedKeys.filter((key) => Object.hasOwn(first, key)).map((key) => `\`${key}\``),
    ];
    if (lost.length > 0) {
      this.findingService.partialMapping(
        `Only the first example's parameters feed readme.example_requests; ${lost.join(', ')} are not carried`,
        { extension: 'x-fern-examples', pointer },
        collector,
      );
    }
    const params = this.mergeExampleParams(first);
    const example: IJsonObject = {
      type: 'request',
      endpoint,
      ...(Object.keys(params).length > 0 ? { params } : {}),
    };
    return [{ keyPath: ['readme', 'example_requests', 'default'], value: example }];
  }

  /** The MCP tool's name; the engine joins it with the description into one `mcp`. */
  public convertMcpName(value: JsonValue): readonly IConfigFragment[] {
    return this.convertMcp('tool_name', value);
  }

  /** The MCP tool's description. */
  public convertMcpDescription(value: JsonValue): readonly IConfigFragment[] {
    return this.convertMcp('description', value);
  }

  /** One MCP setting of the method. */
  private convertMcp(key: string, value: JsonValue): readonly IConfigFragment[] {
    return typeof value === 'string' && value !== '' ? [this.method('mcp', { [key]: value })] : [];
  }

  /** An example's path parameters, query parameters and body, as the request's parameters. */
  private mergeExampleParams(example: IJsonObject): IJsonObject {
    const part = (key: string): IJsonObject => {
      const value = example[key];
      return isJsonObject(value) ? value : {};
    };
    return { ...part('path-parameters'), ...part('query-parameters'), ...part('request') };
  }

  /** A fragment for a setting of the operation's method. */
  private method(setting: string, value: JsonValue): IConfigFragment {
    return { keyPath: ['$method', setting], value };
  }

  /** `get /pets` from `/paths/~1pets/get`, or `null` for a pointer that is not an operation. */
  private toEndpoint(pointer: string): string | null {
    const [, root, path, verb] = pointer
      .split('/')
      .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
    return root === 'paths' && path !== undefined && verb !== undefined ? `${verb} ${path}` : null;
  }
}
