import type { DiagnosticCollector } from '@stainlex/diagnostics';

import { AnnotationPlacement } from '../enums/annotation-placement.enum.js';
import type { IAnnotationRule } from '../interfaces/i-annotation-rule.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import {
  convertDeprecationMessage,
  convertDocumentRetries,
  convertGlobals,
  convertGroup,
  convertIgnore,
  convertMcp,
  convertNameOverride,
  convertPagination,
  convertServerId,
  convertUsageExample,
} from './speakeasy-annotation-conversions.constant.js';
import { reportNoEquivalentAnnotation } from './speakeasy-annotation-report.constant.js';

/** The Terraform provider extensions, which stainlex's Terraform model has no equivalent for (from Speakeasy §2). */
const terraformExtensions: readonly string[] = [
  'x-speakeasy-entity',
  'x-speakeasy-entity-operation',
  'x-speakeasy-match',
  'x-speakeasy-soft-delete-property',
  'x-speakeasy-param-computed',
  'x-speakeasy-param-force-new',
  'x-speakeasy-param-optional',
  'x-speakeasy-param-sensitive',
  'x-speakeasy-param-suppress-diff',
];

/**
 * An extension with no stainlex key: a rule that only reports `Import/NoEquivalent` and writes
 * nothing.
 *
 * @param extensionName - the extension.
 * @param placement - the kind of object it sits on.
 * @param why - why it has no equivalent, ending without a full stop.
 */
function reportingRule(
  extensionName: string,
  placement: AnnotationPlacement,
  why: string,
): IAnnotationRule {
  return {
    extensionName,
    placement,
    configKeys: [],
    convert: (_value, pointer, collector: DiagnosticCollector): readonly IConfigFragment[] => {
      reportNoEquivalentAnnotation(collector, extensionName, pointer, why);
      return [];
    },
  };
}

/** The reason every Terraform extension gives. */
const terraformReason =
  "it describes a Terraform entity, and stainlex's Terraform model (`resources.*.terraform`) differs from Speakeasy's";

/**
 * The annotation rules for `x-speakeasy-*` (M19 plan task 1520; from Speakeasy §2 "Maps with a
 * transform" and "Cannot map"; the MCP rows from M9 design 2 §4).
 *
 * @remarks
 * - Each row writes only keys its `configKeys` name, and each of those is checked against the
 *   key-ownership table before the engine converts, so no row invents a key (P1).
 * - A row whose value cannot map is `Import/PartialMapping` or `Import/NoEquivalent`, naming the
 *   extension and the object; nothing is carried as a dead key.
 * - `x-speakeasy-extension-rewrite` is resolved before the walk, by `SpeakeasySpecPrepareService`.
 * - UNCONFIRMED: the exact forms of `x-speakeasy-usage-example`, `x-speakeasy-server-id` and
 *   `x-speakeasy-mcp`'s annotation fields; the docs name them without showing their shape.
 */
export const speakeasyAnnotationRules: readonly IAnnotationRule[] = [
  {
    extensionName: 'x-speakeasy-group',
    placement: AnnotationPlacement.operation,
    configKeys: ['$resource'],
    convert: convertGroup,
  },
  {
    extensionName: 'x-speakeasy-name-override',
    placement: AnnotationPlacement.operation,
    configKeys: ['$method_name'],
    convert: convertNameOverride,
  },
  reportingRule(
    'x-speakeasy-name-override',
    AnnotationPlacement.schema,
    'a model rename is config on the resource that owns the model, which an annotation on a schema cannot name',
  ),
  reportingRule(
    'x-speakeasy-name-override',
    AnnotationPlacement.parameter,
    'stainlex names a parameter from the spec',
  ),
  {
    extensionName: 'x-speakeasy-pagination',
    placement: AnnotationPlacement.operation,
    configKeys: ['pagination', '$method.paginated'],
    convert: convertPagination,
  },
  {
    extensionName: 'x-speakeasy-retries',
    placement: AnnotationPlacement.document,
    configKeys: ['client_settings.default_retries'],
    convert: convertDocumentRetries,
  },
  reportingRule(
    'x-speakeasy-retries',
    AnnotationPlacement.operation,
    "stainlex sets a retry count per request, and Speakeasy's backoff has none to carry",
  ),
  {
    extensionName: 'x-speakeasy-globals',
    placement: AnnotationPlacement.document,
    configKeys: ['client_settings.opts.$option'],
    convert: convertGlobals,
  },
  {
    extensionName: 'x-speakeasy-ignore',
    placement: AnnotationPlacement.operation,
    configKeys: ['unspecified_endpoints'],
    convert: convertIgnore,
  },
  reportingRule(
    'x-speakeasy-ignore',
    AnnotationPlacement.schema,
    'an ignored schema has no config key; remove it with an `openapi.transforms` entry if the SDK must not have it',
  ),
  reportingRule(
    'x-speakeasy-ignore',
    AnnotationPlacement.parameter,
    'an ignored parameter has no config key; remove it with an `openapi.transforms` entry if the SDK must not have it',
  ),
  reportingRule(
    'x-speakeasy-enum-descriptions',
    AnnotationPlacement.schema,
    'enum member descriptions have no config key',
  ),
  {
    extensionName: 'x-speakeasy-deprecation-message',
    placement: AnnotationPlacement.operation,
    configKeys: ['$method.deprecated'],
    convert: convertDeprecationMessage,
  },
  reportingRule(
    'x-speakeasy-deprecation-message',
    AnnotationPlacement.parameter,
    'stainlex reads a parameter or model deprecation message from `x-stainless-deprecation-message` in the spec, not from config',
  ),
  reportingRule(
    'x-speakeasy-deprecation-message',
    AnnotationPlacement.schema,
    'stainlex reads a parameter or model deprecation message from `x-stainless-deprecation-message` in the spec, not from config',
  ),
  {
    extensionName: 'x-speakeasy-usage-example',
    placement: AnnotationPlacement.operation,
    configKeys: ['readme.example_requests'],
    convert: convertUsageExample,
  },
  {
    extensionName: 'x-speakeasy-server-id',
    placement: AnnotationPlacement.server,
    configKeys: ['environments.$environment'],
    convert: convertServerId,
  },
  {
    extensionName: 'x-speakeasy-mcp',
    placement: AnnotationPlacement.operation,
    configKeys: ['$method.mcp'],
    convert: convertMcp,
  },
  reportingRule(
    'x-speakeasy-errors',
    AnnotationPlacement.operation,
    "stainlex derives its error classes from the spec, and whether they match Speakeasy's is UNCONFIRMED",
  ),
  reportingRule(
    'x-speakeasy-enums',
    AnnotationPlacement.schema,
    'enum member names have no config key; stainlex names them from the values',
  ),
  ...terraformExtensions.flatMap((name) => [
    reportingRule(name, AnnotationPlacement.operation, terraformReason),
    reportingRule(name, AnnotationPlacement.schema, terraformReason),
  ]),
];
