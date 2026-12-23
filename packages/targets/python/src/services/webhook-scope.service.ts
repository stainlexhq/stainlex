import {
  type ICasingModel,
  type IModelDefinition,
  type IResourceModel,
  type ISdkModel,
  WebhookKeyEncoding,
} from '@stainlex/sdk-model';
import {
  type IUnwritableShape,
  type IWrittenResource,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { pythonWebhookRefusalRows as webhookRows } from '../constants/python-client-refusal-rows.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import {
  toNotYetWrittenShape,
  webhookResourceScopeRules,
} from '../constants/unwritable-shape-rules.constant.js';
import { listWrittenWebhookMethods } from '../constants/webhook-method.constant.js';
import type { IShapeSubject } from '../interfaces/i-shape-subject.js';
import type { IWebhookScopeParts } from '../interfaces/i-webhook-scope-parts.js';
import type { IRefusalCheck } from '../interfaces/i-refusal-check.js';

/**
 * Finds the webhook and WebSocket shapes the Python writer does not write (F17, F14; M5 task 416),
 * so each is reported as `Unsupported/NotYetWritten` and the target is not built rather than
 * written without it (P1).
 *
 * @remarks
 * - Webhooks follow lithic-python 0.130.0 (ON-49), the one instance: one verified webhook-unwrap
 *   method on a resource of its own, with a base64 key. Refused, with no instance to write from: a
 *   second method on the resource, an unverified method (no key), a `utf-8` key, a resource that also
 *   has HTTP methods, a second webhooks resource, a webhooks resource with sub-resources (L's has
 *   none; before task 475 they were refused as `sub-resources`), a name that is no snake_case
 *   identifier (L's is `webhooks`, so no pinned SDK shows a webhooks resource renamed; task 476 fix
 *   round), and an event that is neither a declared model nor an object.
 * - An unset `standardwebhooks_extra_name` is refused, naming the key to set, because the default
 *   extra name is UNCONFIRMED (ON-49). ON-49 calls the finding `Config/NotYetHonoured`; a target
 *   writer's only refusal channel is the `Unsupported/NotYetWritten` shape (`ITargetInspection`),
 *   so the key and its owner are named in the shape's description.
 * - A WebSocket method is refused whole, owned by phase 3: the one instance is openai-python's
 *   Realtime file, whose URL, headers and event helpers are vendor-specific and whose generic form
 *   is UNCONFIRMED (part 3 section 3).
 */
export class WebhookScopeService {
  /**
   * @param parts - the layout and the writers whose refusals are reported.
   */
  constructor(private readonly parts: IWebhookScopeParts) {}

  /**
   * Finds the shapes of the top-level resources' webhook-unwrap and WebSocket methods.
   *
   * @param model - the SDK model.
   * @returns the shapes, in resource order, a resource's WebSocket after its webhooks.
   */
  findShapes(model: ISdkModel): IUnwritableShape[] {
    const modelsByName = this.parts.modelFileService.mapModelsByName(model);
    const webhookResources = this.parts.pythonLayoutService.listWebhookResources(model);
    return model.resources
      .filter((resource) => !resource.excludedTargets.includes(pythonTarget))
      .flatMap((resource) => [
        ...this.findWebhookShapes(model, resource, modelsByName, webhookResources),
        ...this.findWebSocketShapes(resource),
      ]);
  }

  /** Refuses what a resource's written webhook-unwrap methods ask that no instance shows. */
  private findWebhookShapes(
    model: ISdkModel,
    resource: IResourceModel,
    modelsByName: ReadonlyMap<string, IModelDefinition>,
    webhookResources: readonly IWrittenResource[],
  ): IUnwritableShape[] {
    const methods = listWrittenWebhookMethods(resource);
    const [method] = methods;
    if (method === undefined) {
      return [];
    }
    const subject = this.toSubject(
      `resource ${resource.name}`,
      `resources.${resource.name}`,
      resource.name,
    );
    const location = webhookResources.find((candidate) => candidate.resource === resource);
    const reasons: readonly IRefusalCheck[] = [
      { isRefused: location === undefined, row: webhookRows.webhookBesideHttpMethods },
      { isRefused: methods.length > 1, row: webhookRows.webhookMethodCount },
      {
        isRefused: location !== undefined && location !== webhookResources[0],
        row: webhookRows.secondWebhooksResource,
      },
      {
        isRefused: resource.subresources.some(
          ({ excludedTargets }) => !excludedTargets.includes(pythonTarget),
        ),
        row: webhookRows.webhookSubresources,
      },
      { isRefused: method.key === null, row: webhookRows.webhookWithoutKey },
      {
        isRefused: method.key?.encoding === WebhookKeyEncoding.utf8,
        row: webhookRows.utf8WebhookKey,
      },
      {
        isRefused: model.pythonTarget?.standardwebhooksExtraName === undefined,
        row: webhookRows.standardwebhooksExtraName,
      },
    ];
    const shapes = [
      ...(location === undefined
        ? []
        : webhookResourceScopeRules
            .filter((rule) => rule.isRefused(resource))
            .map(({ row }) => toNotYetWrittenShape(subject, { row }))),
      ...reasons
        .filter(({ isRefused }) => isRefused)
        .map((refusal) => toNotYetWrittenShape(subject, refusal)),
    ];
    if (shapes.length > 0 || location === undefined) {
      return shapes;
    }
    return this.findEventShapes(location, modelsByName, model.casing, subject);
  }

  /** Says why the event union module cannot be written, when it cannot. */
  private findEventShapes(
    location: IWrittenResource,
    modelsByName: ReadonlyMap<string, IModelDefinition>,
    casing: ICasingModel,
    subject: IShapeSubject,
  ): IUnwritableShape[] {
    try {
      this.parts.webhookFileService.buildEventModules(location, modelsByName, casing);
      return [];
    } catch (error) {
      if (error instanceof UnwritableSdkModelException) {
        return [
          toNotYetWrittenShape(subject, {
            row: webhookRows.webhookEventTypes,
            reason: error.reason,
          }),
        ];
      }
      throw error;
    }
  }

  /** Refuses a written WebSocket method: phase 3, to be re-checked on new evidence. */
  private findWebSocketShapes({ name, webSocketMethod }: IResourceModel): IUnwritableShape[] {
    if (webSocketMethod === null || webSocketMethod.excludedTargets.includes(pythonTarget)) {
      return [];
    }
    return [
      toNotYetWrittenShape(
        this.toSubject(
          `websocket method ${name}.${webSocketMethod.name}`,
          webSocketMethod.configKeyPath,
          `${name}.${webSocketMethod.name}`,
        ),
        { row: webhookRows.webSocketMethod },
      ),
    ];
  }

  /** A subject only the config makes, located at one key, the member `name` names. */
  private toSubject(description: string, configKeyPath: string, name: string): IShapeSubject {
    return { description, specPointer: null, configKeyPath, name };
  }
}
