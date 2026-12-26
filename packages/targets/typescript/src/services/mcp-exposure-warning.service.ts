import type { IMethodModel, ISdkModel } from '@stainlex/sdk-model';
import type { ITargetWarning } from '@stainlex/writer-kit';

import type { IMcpMethodRequest } from '../interfaces/i-mcp-method-request.js';
import type { IMcpWarningFinder } from '../interfaces/i-mcp-warning-finder.js';
import type { ResourceLayoutService } from './resource-layout.service.js';

/** One parameter of a path template, whatever its name. */
const pathParameterPattern = /\{[^}]*\}/g;

/** Stands for a parameter: no decoded path the server accepts holds a control character. */
const parameterMark = '\0';

/** What a decoded segment must not hold for the server to accept the path. */
const ambiguousTextPattern = /[\\\p{Cc}]|%[0-9a-f]{2}/iu;

/** Decodes one segment of a path; `null` when it is not valid percent-encoding. */
const decodeSegment = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
};

/** Whether the server accepts a decoded segment, a parameter in it as any letter. */
const isClearSegment = (segment: string | null, isLast: boolean): boolean =>
  segment !== null &&
  !ambiguousTextPattern.test(segment) &&
  !segment.split('/').some((part) => part === '.' || part === '..') &&
  (segment !== '' || isLast);

/**
 * Writes a method's request as the server's matcher compares it: the HTTP method and the decoded segments, without a
 * query or a fragment, and every parameter alike. `null` for a path the server accepts no request to.
 */
const toRequest = ({ httpMethod, path }: IMethodModel): string | null => {
  const [pathname = ''] = path.replace(pathParameterPattern, parameterMark).split(/[?#]/u, 1);
  const segments = pathname.split('/').slice(1);
  const isAccepted =
    pathname.startsWith('/') &&
    !pathname.includes(';') &&
    segments.every((segment, index) =>
      isClearSegment(
        decodeSegment(segment.replaceAll(parameterMark, 'x')),
        index === segments.length - 1,
      ),
    );
  return isAccepted ? JSON.stringify([httpMethod, ...segments.map(decodeSegment)]) : null;
};

/** Whether a blocked pattern matches a method's name. One that is not a regular expression matches nothing here. */
const isBlocked = (name: string, patterns: readonly string[]): boolean =>
  patterns.some((pattern) => {
    try {
      return new RegExp(pattern).test(name);
    } catch {
      return false;
    }
  });

/**
 * Warns of a method `mcp: false` hides whose request another, exposed method also sends (F31, R49).
 *
 * @remarks
 * The generated server's gate judges requests, not names, because submitted code can send one without naming a method. So
 * the hidden method's request stays allowed while the exposed method is, which the config's owner surely did not mean.
 *
 * Two methods send the same request when their decoded templates are equal, as the server's matcher has it
 * (`runtime/mcp-server/src/request-templates.ts`, a template this package cannot import): a template that is wider, or
 * only overlaps, never reaches a hidden method, so it needs no warning. Nor does a request that the config blocks by the
 * name of any method that sends it (R60). The spec holds the two to one answer.
 *
 * Only an SDK whose MCP server has the code tool is judged: nothing else sends requests.
 */
export class McpExposureWarningService implements IMcpWarningFinder {
  /**
   * @param resourceLayoutService - lists the resources and methods the SDK has.
   */
  constructor(private readonly resourceLayoutService: ResourceLayoutService) {}

  /**
   * Lists the warnings.
   *
   * @param model - the SDK model, as the TypeScript writer writes it.
   * @returns one `MCP/HiddenMethodReachable` per such hidden method, in the SDK's order, located at the method.
   */
  listWarnings(model: ISdkModel): readonly ITargetWarning[] {
    const mcpServer = model.typescriptTarget?.mcpServer;
    if (mcpServer?.isCodeToolEnabled !== true) {
      return [];
    }
    const calls = this.listRequests(model);
    const blockedRequests = new Set(
      calls
        .filter(({ name }) => isBlocked(name, mcpServer.codePermissions.blockedMethodPatterns))
        .map(({ request }) => request),
    );
    return calls
      .filter(({ method }) => !method.mcp.isExposed)
      .flatMap((hidden) => {
        const senders = calls.filter(
          ({ method, request }) =>
            method.mcp.isExposed && request !== null && request === hidden.request,
        );
        const isReachable = senders.length > 0 && !blockedRequests.has(hidden.request);
        return !isReachable ? [] : [this.toWarning(hidden, senders)];
      });
  }

  /** Lists every method the SDK has, the client's own first, with its config name and the request it sends. */
  private listRequests(model: ISdkModel): IMcpMethodRequest[] {
    return [
      ...this.toRequests(model.client.methods, []),
      ...this.resourceLayoutService
        .listWrittenResources(model)
        .flatMap(({ names, resource }) => this.toRequests(resource.methods, names)),
    ];
  }

  private toRequests(
    methods: readonly IMethodModel[],
    resourceNames: readonly string[],
  ): IMcpMethodRequest[] {
    return this.resourceLayoutService.listWrittenMethods(methods).map((method) => ({
      method,
      name: [...resourceNames, method.name].join('.'),
      request: toRequest(method),
    }));
  }

  private toWarning(
    { method, name }: IMcpMethodRequest,
    senders: readonly IMcpMethodRequest[],
  ): ITargetWarning {
    const senderNames = senders.map((sender) => `\`${sender.name}\``).join(', ');
    const request = `${method.httpMethod.toUpperCase()} ${method.path}`;
    return {
      code: 'MCP/HiddenMethodReachable',
      specPointer: null,
      configKeyPath: method.configKeyPath,
      description: `\`${name}\` is hidden from the MCP server with \`mcp: false\`, but ${senderNames} ${
        senders.length === 1 ? 'sends' : 'send'
      } the same request (${request}), so code the server runs can still make it. Set \`mcp: false\` there too, or remove it here`,
      detail: 'Owner: F31, phase 3 (R49).',
    };
  }
}
