import { ShapeEvidence } from '@stainlex/writer-kit';

import { pythonPhase3Owner, toPythonRefusalRow } from './python-target.constant.js';

/**
 * The Python refusal registry's rows for the package, the client, its options and security
 * schemes, the resources and the pagination schemes (task 1312, design v1 §6.2). Each row's
 * reason is the text the rule completes "<subject>: <reason>" with; a rule that names more (the
 * role, the header, the clashing name) gives its own reason beside the row.
 *
 * @remarks
 * The evidence is what the code records of each: a rule the code says no pinned Python SDK shows
 * (tasks 435, 475, 476) is `unseen`; a missing or contradictory config value is `notApplicable`;
 * the rest record no survey.
 */
export const pythonClientRefusalRows = {
  packageNameNotSet: toPythonRefusalRow(
    'targets.python.package_name is not set',
    'targets.python.package_name must be set',
    ShapeEvidence.notApplicable,
  ),
  nameNotIdentifier: toPythonRefusalRow(
    'a name that is no snake_case Python identifier',
    'names that are no snake_case Python identifier are not supported',
    ShapeEvidence.unseen,
  ),
  noEnvironment: toPythonRefusalRow(
    'no environment',
    'an environment must be configured',
    ShapeEvidence.notApplicable,
  ),
  serverVariables: toPythonRefusalRow(
    'server variables',
    'environments with server variables are not supported',
    ShapeEvidence.unsurveyed,
  ),
  clientMethods: toPythonRefusalRow(
    'client methods',
    'methods on the client itself are not supported',
    ShapeEvidence.unsurveyed,
  ),
  packageConstants: toPythonRefusalRow(
    'package constants',
    'package constants are not supported',
    ShapeEvidence.unsurveyed,
  ),
  optionNotString: toPythonRefusalRow(
    'not a string',
    'client options that are not strings are not supported',
    ShapeEvidence.unsurveyed,
  ),
  optionServerVariable: toPythonRefusalRow(
    'a server variable',
    'client options that fill a server variable are not supported',
    ShapeEvidence.unseen,
  ),
  optionDefault: toPythonRefusalRow(
    'a default value',
    'client options with a default value are not supported',
    ShapeEvidence.unseen,
  ),
  credentialSentBesideScheme: toPythonRefusalRow(
    'sent beside its scheme',
    'a credential option also sent outside its security scheme is not supported',
    ShapeEvidence.unseen,
  ),
  optionSentOutsideHeader: toPythonRefusalRow(
    'sent outside a header',
    'client options sent as a query, body or path parameter are not supported',
    ShapeEvidence.unseen,
  ),
  keyOptionCredential: toPythonRefusalRow(
    'a credential',
    'a webhook key option that is also a credential is not supported',
    ShapeEvidence.unsurveyed,
  ),
  keyOptionRequired: toPythonRefusalRow(
    'required',
    'a required webhook key option is not supported',
    ShapeEvidence.unsurveyed,
  ),
  keyOptionSent: toPythonRefusalRow(
    'sent beside its scheme',
    'a webhook key option sent with requests is not supported',
    ShapeEvidence.unsurveyed,
  ),
  digestScheme: toPythonRefusalRow(
    'a digest scheme',
    'digest authentication is not supported',
    ShapeEvidence.unseen,
  ),
  cookieApiKey: toPythonRefusalRow(
    'an API key in a cookie',
    'API keys sent in a cookie are not supported',
    ShapeEvidence.unsurveyed,
  ),
  schemeWithoutOption: toPythonRefusalRow(
    'no client option for one of its credentials',
    'a security scheme needs a client option for each of its credentials',
    ShapeEvidence.notApplicable,
  ),
  schemeHeaderTaken: toPythonRefusalRow(
    'a header another scheme writes',
    'two security schemes would send the same header',
    ShapeEvidence.notApplicable,
  ),
  customResource: toPythonRefusalRow(
    'custom: true',
    'custom resources are not supported',
    ShapeEvidence.unsurveyed,
  ),
  resourcePythonNameTaken: toPythonRefusalRow(
    'the Python name of another resource',
    'two resources would have the same Python name',
    ShapeEvidence.unseen,
  ),
  subresourceWebhookMethods: toPythonRefusalRow(
    'webhook-unwrap methods in a sub-resource, which no pinned Python SDK shows',
    'webhook-unwrap methods in a sub-resource are not supported',
    ShapeEvidence.unseen,
  ),
  subresourceWebSocketMethod: toPythonRefusalRow(
    'a WebSocket method in a sub-resource, which no pinned Python SDK shows',
    'WebSocket methods in a sub-resource are not supported',
    ShapeEvidence.unseen,
  ),
  subresourceNamedLikeParent: toPythonRefusalRow(
    "a sub-resource named like its parent, whose module would be the parent's own",
    'a sub-resource named like its parent resource is not supported',
    ShapeEvidence.unsurveyed,
  ),
  methodNamedLikeSubresource: toPythonRefusalRow(
    'a method named like one of its sub-resources, which no pinned Python SDK shows',
    'a method named like a sub-resource of its resource is not supported',
    ShapeEvidence.unseen,
  ),
  paginationItemsField: toPythonRefusalRow(
    'no items field',
    'pagination schemes with no items field are not supported',
    ShapeEvidence.notApplicable,
  ),
  paginationPreviousCursorInBody: toPythonRefusalRow(
    'a previous cursor sent in the body',
    'a previous-page cursor sent in the request body is not supported',
    ShapeEvidence.unsurveyed,
  ),
  paginationOffsetInBody: toPythonRefusalRow(
    'an offset sent in the body',
    'offset pagination with its offset in the request body is not supported',
    ShapeEvidence.unsurveyed,
  ),
  paginationPageInBody: toPythonRefusalRow(
    'a page number read from the request and sent in the body',
    'page_number pagination with no current page field and its page in the request body is not supported',
    ShapeEvidence.unsurveyed,
  ),
  // The offset kind is written since task 1326 (GP pagination.py:91-116@a64efa11) and cursor_url
  // since task 1383 (SP pagination.py:15-52@b51a3cc6), so every kind the config accepts has a page:
  // this row only guards a kind added to the SDK model before its Python page.
  paginationKind: toPythonRefusalRow(
    'a kind no observed page covers',
    'this pagination type is not supported',
    ShapeEvidence.unseen,
  ),
  paginationContinueOnEmpty: toPythonRefusalRow(
    'continue_on_empty_items, which no observed page overrides',
    'continue_on_empty_items is not supported',
    ShapeEvidence.unseen,
  ),
  paginationDescription: toPythonRefusalRow(
    'a description, which no observed page carries',
    'a description on a pagination scheme is not supported',
    ShapeEvidence.unseen,
  ),
  paginationField: toPythonRefusalRow(
    'a request field nested, a field read from a header as a type no page coerces or into a holder, or of another purpose',
    'a pagination field of this kind is not supported',
    ShapeEvidence.unsurveyed,
  ),
  // Beside the `Model/GeneratedNameClash` Error, which names the clash (task 1387).
  paginationHolderName: toPythonRefusalRow(
    'a holder model named like a declared model',
    'a pagination field holder named like a declared model is not supported',
    ShapeEvidence.notApplicable,
  ),
  paginationCursor: toPythonRefusalRow(
    'a cursor without its param or field',
    'a cursor needs both its request parameter and its response field',
    ShapeEvidence.notApplicable,
  ),
};

/**
 * The Python refusal registry's rows for the webhooks and WebSocket shapes design §5 re-owns to
 * phase 3, to be re-checked on new evidence (`WebhookScopeService`, M5 task 416, ON-49).
 */
export const pythonWebhookRefusalRows = {
  webhookBesideHttpMethods: toPythonRefusalRow(
    'webhook-unwrap methods beside HTTP methods',
    'webhook-unwrap methods beside HTTP methods in one resource are not supported',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
  webhookMethodCount: toPythonRefusalRow(
    'more than one webhook-unwrap method',
    'more than one webhook-unwrap method is not supported',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
  secondWebhooksResource: toPythonRefusalRow(
    'a second webhooks resource, which would write the same event union module',
    'a second webhooks resource is not supported',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
  webhookSubresources: toPythonRefusalRow(
    'sub-resources in a webhooks resource',
    'sub-resources in a webhooks resource are not supported',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
  webhookWithoutKey: toPythonRefusalRow(
    'a webhook-unwrap method with no key',
    'webhook-unwrap methods with no key are not supported',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
  utf8WebhookKey: toPythonRefusalRow(
    'a utf-8 webhook key',
    'utf-8 webhook keys are not supported',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
  standardwebhooksExtraName: toPythonRefusalRow(
    'targets.python.options.standardwebhooks_extra_name is not set, and its default is UNCONFIRMED',
    'targets.python.options.standardwebhooks_extra_name must be set',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
  webhookCustomResource: toPythonRefusalRow(
    'custom: true',
    'custom webhooks resources are not supported',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
  webhooksResourceName: toPythonRefusalRow(
    'a webhooks resource name that is no snake_case Python identifier, which no pinned SDK shows renamed',
    'a webhooks resource name that is no snake_case Python identifier is not supported',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
  webhookEventTypes: toPythonRefusalRow(
    'an event type the event union module cannot write',
    'webhook event types of this shape are not supported',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
  webSocketMethod: toPythonRefusalRow(
    'not written yet, no observed Python SDK is a generic instance',
    'WebSocket methods are not supported',
    ShapeEvidence.unseen,
    pythonPhase3Owner,
  ),
};
