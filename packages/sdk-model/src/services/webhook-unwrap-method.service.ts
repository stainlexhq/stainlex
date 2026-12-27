import type { IMethodConfig } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnosticLocation } from '@stainlex/diagnostics';
import type { IOpenApiDiscriminator, IOpenApiOperation, IOpenApiPathItem } from '@stainlex/openapi';

import { webhookUnwrapKeyFindings as keyFindings } from '../constants/webhook-unwrap-key-findings.constant.js';
import { webhookUnwrapMethodType } from '../constants/method-type.constant.js';
import { HttpMethod } from '../enums/http-method.enum.js';
import { SchemaDirection } from '../enums/schema-direction.enum.js';
import { WebhookKeyEncoding } from '../enums/webhook-key-encoding.enum.js';
import type { ILocatedSchemaNode } from '../interfaces/i-located-schema-node.js';
import type { IMethodDeclaration } from '../interfaces/i-method-declaration.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { IResourceScope } from '../interfaces/i-resource-scope.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { IWebhookEventBodies } from '../interfaces/i-webhook-event-bodies.js';
import type { IWebhookEventSource } from '../interfaces/i-webhook-event-source.js';
import type { IWebhookKeyModel } from '../interfaces/i-webhook-key-model.js';
import type { IWebhookUnwrapMethodModel } from '../interfaces/i-webhook-unwrap-method-model.js';
import type { IWebhookUnwrapMethodParts } from '../interfaces/i-webhook-unwrap-method-parts.js';

/** The `webhooks` section of a 3.1 spec, which holds the webhook operations. */
const webhooksKey = 'webhooks';

/** The prefix of an `event_types` value written as a pointer into `webhooks` (UNCONFIRMED, D38). */
const webhookPointerPrefix = '#/webhooks/';

/**
 * The honoured method keys a webhook-unwrap method can never apply (D49), because it binds no
 * endpoint: they belong to an `http` or `alias` method, `streaming` included (F14, M2b task 71),
 * and `skip_test_reason`, since stainlex writes no endpoint test for a webhook-unwrap method (F35,
 * OD-52). Whether Stainless tests one is UNCONFIRMED; if it does, `Config/NotYetHonoured` is the
 * code.
 */
const notApplicableKeys: ReadonlyArray<keyof IMethodConfig> = [
  'endpoint',
  'to',
  'positional_params',
  'unwrap_response',
  'body_param_name',
  'paginated',
  'streaming',
  'skip_test_reason',
];

/**
 * Maps one `type: webhook_unwrap` method onto the spec's 3.1 `webhooks` operations (F17).
 *
 * @remarks
 * - The events are the operations `event_types` names, in its order; empty or absent, every
 *   operation of `webhooks`, in spec order. An `event_types` value names a `webhooks` entry, bare or
 *   as `#/webhooks/<name>` (UNCONFIRMED, D38: no source shows the value's form). Every operation of
 *   that entry is an event.
 * - The event type is one union of each operation's JSON request body schema, typed as a response is
 *   (the SDK receives it), discriminated by `discriminator`: a property name, or an OpenAPI
 *   discriminator object, whose `mapping` is read as a `oneOf`'s.
 * - Checks, each an Error that leaves the method out: no `webhooks` (`Webhook/OASWebhooksMissing`),
 *   an `event_types` value naming no operation (`Webhook/OperationNotFound`), an operation whose
 *   request body is missing or not JSON (`Webhook/UnsupportedContentType`; a missing body is
 *   UNCONFIRMED, D38).
 * - `webhook_key_opt` as a name is that option with `base64`; the object form gives its `encoding`;
 *   `null` or absent is the unverified form. One naming no `client_settings.opts` entry is
 *   `ClientOpt/NotFound` (Warning) and the unverified form.
 * - `description` and `summary` are read (MB-13). Its honoured `http` keys and a `websocket`
 *   method's keys are `Config/KeyNotApplicable`, and `document` is `Config/NotYetHonoured`: no
 *   webhook snippet is documented yet.
 */
export class WebhookUnwrapMethodService {
  /**
   * @param parts - the key-path, pointer, endpoint-shape, type-reference and method-config services.
   */
  constructor(private readonly parts: IWebhookUnwrapMethodParts) {}

  /**
   * Maps one webhook-unwrap method.
   *
   * @param scope - the resource that declares it.
   * @param method - the method's declaration.
   * @param context - the build context.
   * @returns the method, or `null` when an Error leaves it out.
   */
  mapMethod(
    scope: IResourceScope,
    method: IMethodDeclaration,
    context: ISdkModelBuildContext,
  ): IWebhookUnwrapMethodModel | null {
    const { declaration, location } = method;
    const methodTokens = [...scope.keyTokens, 'methods', method.name];
    this.reportIgnoredKeys(methodTokens, declaration, context);
    const events = this.listEvents(methodTokens, declaration, location, context);
    if (events === null) {
      return null;
    }
    const discriminator = this.resolveDiscriminator(
      methodTokens,
      declaration.discriminator,
      context,
    );
    const attributes = this.parts.methodConfigReadService.readAttributes(
      scope,
      declaration,
      location,
      context,
    );
    return {
      name: method.name,
      event: this.parts.typeReferenceService.buildLocatedUnion(events.bodies, discriminator, {
        ...context,
        direction: SchemaDirection.response,
      }),
      discriminator: discriminator?.propertyName ?? null,
      key: this.resolveKey(methodTokens, declaration.webhook_key_opt, context),
      description: declaration.description ?? null,
      summary: declaration.summary ?? null,
      deprecation: attributes.deprecation,
      excludedTargets: attributes.excludedTargets,
      cli: attributes.cli,
      configKeyPath: this.parts.keyPathService.format(methodTokens),
      eventSpecPointers: events.operationPointers,
    };
  }

  /**
   * Whether a resource of the tree, at any depth, has a webhook-unwrap method that was built: such
   * an SDK has something to generate (OD-17).
   *
   * @param resources - the resource tree.
   * @returns `true` when one has; a method left out does not count.
   */
  hasWebhookUnwrapMethod(resources: readonly IResourceModel[]): boolean {
    return resources.some(
      ({ webhookUnwrapMethods, subresources }) =>
        webhookUnwrapMethods.length > 0 || this.hasWebhookUnwrapMethod(subresources),
    );
  }

  /**
   * Lists the webhook operations the built webhook-unwrap methods of a resource tree unwrap, which
   * the extension scan judges as written (F17).
   *
   * @param resources - the resource tree.
   * @returns each method's `eventSpecPointers`, depth first in config order, each once.
   */
  listEventSpecPointers(resources: readonly IResourceModel[]): string[] {
    const pointers = resources.flatMap(({ webhookUnwrapMethods, subresources }) => [
      ...webhookUnwrapMethods.flatMap(({ eventSpecPointers }) => eventSpecPointers),
      ...this.listEventSpecPointers(subresources),
    ]);
    return [...new Set(pointers)];
  }

  /**
   * Lists the request body schema of each event, reporting what cannot be one, and the pointer of
   * each event operation.
   *
   * @returns the schemas and operation pointers in event order, or `null` after at least one Error.
   */
  private listEvents(
    methodTokens: readonly string[],
    declaration: IMethodConfig,
    location: IDiagnosticLocation,
    context: ISdkModelBuildContext,
  ): IWebhookEventBodies | null {
    const webhooks = context.spec.document.webhooks ?? {};
    const webhookNames = Object.keys(webhooks);
    if (webhookNames.length === 0) {
      context.collector.add({
        code: 'Webhook/OASWebhooksMissing',
        severity: DiagnosticSeverity.error,
        location,
        target: null,
        message: `${this.toKeyPath(methodTokens)} is a webhook_unwrap method, but the spec has no webhooks section, so it is not generated.`,
        fix: 'Declare the events under the OpenAPI 3.1 top-level webhooks.',
      });
      return null;
    }
    const events = this.resolveEvents(methodTokens, declaration, webhookNames, context);
    const entries = events?.flatMap((event) =>
      this.listBodies(event, webhooks[event.webhookName], context),
    );
    const hasError = entries === undefined || entries.length === 0 || entries.includes(null);
    return hasError
      ? null
      : {
          bodies: entries.flatMap((entry) => entry ?? []),
          operationPointers: (events ?? []).flatMap(({ webhookName }) =>
            Object.values(HttpMethod)
              .filter((httpMethod) => webhooks[webhookName]?.[httpMethod] !== undefined)
              .map((httpMethod) =>
                this.parts.specPointerService.format([webhooksKey, webhookName, httpMethod]),
              ),
          ),
        };
  }

  /**
   * Resolves a method's events: the `webhooks` entries `event_types` names, under its keys, else
   * every entry under its own name.
   *
   * @returns the events, or `null` when an `event_types` value names no entry, after its finding.
   */
  private resolveEvents(
    methodTokens: readonly string[],
    declaration: IMethodConfig,
    webhookNames: readonly string[],
    context: ISdkModelBuildContext,
  ): IWebhookEventSource[] | null {
    const eventTypes = Object.entries(declaration.event_types ?? {});
    if (eventTypes.length === 0) {
      return webhookNames.map((webhookName) => ({ eventName: webhookName, webhookName }));
    }
    const events = eventTypes.map(([eventName, operation]) => {
      const written = String(operation);
      const webhookName = written.startsWith(webhookPointerPrefix)
        ? written.slice(webhookPointerPrefix.length)
        : written;
      if (webhookNames.includes(webhookName)) {
        return { eventName, webhookName };
      }
      const eventTokens = [...methodTokens, 'event_types', eventName];
      context.collector.add({
        code: 'Webhook/OperationNotFound',
        severity: DiagnosticSeverity.error,
        location: this.locateKey(eventTokens, context),
        target: null,
        message: `${this.toKeyPath(eventTokens)} names the webhook ${webhookName}, which the spec's webhooks section does not have.`,
        fix: `Name an entry of webhooks: ${webhookNames.join(', ')}.`,
      });
      return null;
    });
    return events.includes(null) ? null : events.flatMap((event) => event ?? []);
  }

  /**
   * Lists the JSON request body of each operation of one event's `webhooks` entry, in HTTP-method
   * order. An entry with no operation, such as a path-item `$ref` (not followed yet) or one with
   * only `parameters`, is `Webhook/OperationNotFound` (UNCONFIRMED, D38).
   *
   * @returns one schema per operation, named by the event; one `null` for an entry with no
   *   operation, or in place of an operation whose body is missing or not JSON, after its finding.
   */
  private listBodies(
    event: IWebhookEventSource,
    pathItem: IOpenApiPathItem | undefined,
    context: ISdkModelBuildContext,
  ): Array<ILocatedSchemaNode | null> {
    const bodies = Object.values(HttpMethod).flatMap((httpMethod) => {
      const operation = pathItem?.[httpMethod];
      const operationSegments = [webhooksKey, event.webhookName, httpMethod];
      return pathItem === undefined || operation === undefined
        ? []
        : [this.resolveEventBody(pathItem, operation, operationSegments, context)];
    });
    if (bodies.length > 0) {
      return bodies.map((body) =>
        body === null ? null : { ...body, fallbackName: event.eventName },
      );
    }
    this.parts.schemaDiagnosticService.report(context, {
      code: 'Webhook/OperationNotFound',
      severity: DiagnosticSeverity.error,
      jsonPointer: this.parts.specPointerService.format([webhooksKey, event.webhookName]),
      message: `The webhook ${event.webhookName} has no operation (a path-item $ref is not followed yet), so the method that unwraps it is not generated.`,
      fix: 'Write the webhook operation, such as post, under the entry itself.',
    });
    return [null];
  }

  /**
   * Resolves one webhook operation's JSON request body schema.
   *
   * @param operationSegments - the operation's pointer segments, `['webhooks', name, verb]`.
   * @returns the schema, located; or `null` when the body is missing or not JSON, after its finding.
   *   The finding is raised once per body, however many methods unwrap it.
   */
  private resolveEventBody(
    pathItem: IOpenApiPathItem,
    operation: IOpenApiOperation,
    operationSegments: readonly string[],
    context: ISdkModelBuildContext,
  ): Omit<ILocatedSchemaNode, 'fallbackName'> | null {
    const { requestBody } = this.parts.endpointShapeService.resolveParts(
      pathItem,
      operation,
      operationSegments,
      context,
    );
    if (requestBody?.isJson === true) {
      return { node: requestBody.jsonSchema ?? true, location: requestBody.schemaLocation };
    }
    this.parts.schemaDiagnosticService.report(context, {
      code: 'Webhook/UnsupportedContentType',
      severity: DiagnosticSeverity.error,
      jsonPointer: this.parts.specPointerService.format([...operationSegments, 'requestBody']),
      message: `The webhook ${operationSegments[1] ?? ''} has ${requestBody?.mediaType ?? 'no'} request body, not application/json, so the method that unwraps it is not generated.`,
      fix: 'Give the webhook an application/json request body.',
    });
    return null;
  }

  /**
   * Resolves the signing key from `webhook_key_opt`, reporting an option the client does not have.
   *
   * @returns the key, or `null` for the unverified form.
   */
  private resolveKey(
    methodTokens: readonly string[],
    keyOption: IMethodConfig['webhook_key_opt'],
    context: ISdkModelBuildContext,
  ): IWebhookKeyModel | null {
    if (keyOption === undefined || keyOption === null) {
      return null;
    }
    const key = this.toKeyModel(keyOption);
    if (key !== null && Object.hasOwn(context.config.client_settings?.opts ?? {}, key.optionName)) {
      return key;
    }
    const keyTokens = [...methodTokens, 'webhook_key_opt'];
    const named =
      key === null
        ? 'names no client option'
        : `names the client option ${key.optionName}, which client_settings.opts does not declare`;
    context.collector.add({
      code: 'ClientOpt/NotFound',
      severity: DiagnosticSeverity.warning,
      location: this.locateKey(keyTokens, context),
      target: null,
      message: `${this.toKeyPath(keyTokens)} ${named}, so the method does not verify.`,
      fix: 'Name an option that client_settings.opts declares.',
    });
    return null;
  }

  /**
   * Reads a set `webhook_key_opt`: a name is that option with `base64`, the object form as given.
   *
   * @returns the key, or `null` for an object form without a `name`.
   */
  private toKeyModel(
    keyOption: NonNullable<IMethodConfig['webhook_key_opt']>,
  ): IWebhookKeyModel | null {
    if (typeof keyOption === 'string') {
      return { optionName: keyOption, encoding: WebhookKeyEncoding.base64 };
    }
    if (keyOption.name === undefined) {
      return null;
    }
    const isUtf8 = keyOption.encoding === WebhookKeyEncoding.utf8.valueOf();
    return {
      optionName: keyOption.name,
      encoding: isUtf8 ? WebhookKeyEncoding.utf8 : WebhookKeyEncoding.base64,
    };
  }

  /**
   * Reads `discriminator` as an OpenAPI discriminator object. An object without `propertyName`
   * discriminates nothing, so its `mapping` can never apply (`Config/KeyNotApplicable`, D49).
   *
   * @returns the discriminator, or `undefined` when it is unset or has no `propertyName`.
   */
  private resolveDiscriminator(
    methodTokens: readonly string[],
    discriminator: IMethodConfig['discriminator'],
    context: ISdkModelBuildContext,
  ): IOpenApiDiscriminator | undefined {
    if (discriminator === undefined || typeof discriminator === 'string') {
      return discriminator === undefined ? undefined : { propertyName: discriminator };
    }
    const { propertyName, mapping } = discriminator;
    if (propertyName === undefined) {
      this.parts.methodConfigReadService.reportIgnoredKey(
        [...methodTokens, 'discriminator', 'mapping'],
        mapping === undefined ? null : keyFindings.unmappedDiscriminator,
        context,
      );
      return undefined;
    }
    return { propertyName, ...(mapping === undefined ? {} : { mapping: { ...mapping } }) };
  }

  /**
   * Reports the honoured keys a webhook-unwrap method does not apply: its `http` keys and another
   * variant's keys (`MethodConfigReadService.reportForeignVariantKeys`) can never apply, and
   * `document` is not honoured on it yet.
   */
  private reportIgnoredKeys(
    methodTokens: readonly string[],
    declaration: IMethodConfig,
    context: ISdkModelBuildContext,
  ): void {
    const { methodConfigReadService } = this.parts;
    for (const key of notApplicableKeys) {
      methodConfigReadService.reportIgnoredKey(
        [...methodTokens, key],
        declaration[key] === undefined ? null : keyFindings.endpointKey,
        context,
      );
    }
    methodConfigReadService.reportForeignVariantKeys(
      methodTokens,
      declaration,
      webhookUnwrapMethodType,
      context,
    );
    methodConfigReadService.reportIgnoredKey(
      [...methodTokens, 'document'],
      declaration.document === undefined ? null : keyFindings.document,
      context,
    );
  }

  /** Writes a config key's path. */
  private toKeyPath(tokens: readonly string[]): string {
    return this.parts.keyPathService.format(tokens);
  }

  /** Locates a config key. */
  private locateKey(
    tokens: readonly string[],
    context: ISdkModelBuildContext,
  ): IDiagnosticLocation {
    return this.parts.keyPathService.locateConfigKey(context.configDocument, tokens);
  }
}
