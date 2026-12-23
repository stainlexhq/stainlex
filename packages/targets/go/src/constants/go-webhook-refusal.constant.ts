import { type IUnwritableShape, type IUnwritableShapeRow, toRowShape } from '@stainlex/writer-kit';

import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import { goTarget } from './go-target.constant.js';
import { goClientRefusalRows } from './go-client-refusal-rows.constant.js';

/**
 * Lists the webhook and WebSocket shapes of a resource the Go writer refuses (M5 task 459), each as
 * `Unsupported/NotYetWritten` owned by phase 3, so the target is not built without them (P1).
 *
 * @remarks
 * Task 440's verdicts: no pinned SDK shows a WebSocket (K, O, L, H and A have none; openai-go is
 * inadmissible), and none shows webhooks on v2. The one webhooks instance, lithic-go's v1
 * `webhook.go` (ON-50), needs `standard-webhooks` in the offline module cache, which one online
 * seeding run adds, so webhooks are refused on both surfaces until then. A method Go is excluded from
 * (`skip` or `only`) is not refused.
 *
 * @param resource - a resource Go writes, top-level or nested.
 * @returns the shapes: the webhook-unwrap methods first, then the WebSocket method.
 */
export const listWebhookRefusals = (resource: IGoWrittenResource): IUnwritableShape[] => {
  const { resourcePath, webSocketMethod, webhookUnwrapMethods } = resource;
  const name = resourcePath.join('.');
  const toShape = (
    row: IUnwritableShapeRow,
    what: string,
    configKeyPath: string,
  ): IUnwritableShape =>
    toRowShape(row, {
      description: `resource ${name}: ${what}`,
      specPointer: null,
      configKeyPath,
      subject: name,
    });
  return [
    ...(webhookUnwrapMethods.some(({ excludedTargets }) => !excludedTargets.includes(goTarget))
      ? [
          toShape(
            goClientRefusalRows.webhookMethods,
            'webhook-unwrap methods, which no pinned v2 SDK shows and whose one v1 instance needs standard-webhooks seeded (ON-50)',
            `resources.${resourcePath.join('.subresources.')}`,
          ),
        ]
      : []),
    ...(webSocketMethod === null || webSocketMethod.excludedTargets.includes(goTarget)
      ? []
      : [
          toShape(
            goClientRefusalRows.webSocketMethod,
            'a WebSocket method, which no pinned SDK shows',
            webSocketMethod.configKeyPath,
          ),
        ]),
  ];
};
