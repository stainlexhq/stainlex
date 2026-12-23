import {
  type IUnwritableShape,
  type IUnwritableShapeRow,
  ShapeEvidence,
  toRowShape,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';

import { goPhase3Owner, goShapeOwner } from './go-written-scope.constant.js';

/**
 * Declares one row of the Go refusal registry (task 1312): every Go refusal is of kind
 * `notYetWritten`.
 *
 * @param reason - the internal reason, as the rule names it.
 * @param userPhrase - why it cannot be written, in the user's words.
 * @param evidence - what the pinned Stainless SDKs show of it.
 * @param owner - who writes it: F23's M5 writer unless design §5 re-owns it to phase 3.
 * @returns the row.
 */
export const toGoRefusalRow = (
  reason: string,
  userPhrase: string,
  evidence: ShapeEvidence,
  owner: string = goShapeOwner,
): IUnwritableShapeRow => ({
  kind: UnwritableShapeKind.notYetWritten,
  userPhrase,
  reason,
  owner,
  evidence,
});

/**
 * Builds one Go refusal only the config makes, from its registry row: located at its config key,
 * with no spec node.
 *
 * @param row - the row.
 * @param configKeyPath - the config key that makes it.
 * @param description - what it is, naming its subject; the row's reason when that says it all.
 * @param subject - the member it belongs to, as the config names it, when it is one member's.
 * @returns the shape.
 */
export const toConfigShape = (
  row: IUnwritableShapeRow,
  configKeyPath: string,
  description: string = row.reason,
  subject?: string,
): IUnwritableShape => toRowShape(row, { description, specPointer: null, configKeyPath, subject });

/**
 * The Go refusal registry's rows for the package, the surface options, the client, its security
 * schemes and options, the resources, their webhooks and streams, and the names declared twice
 * (task 1312, design v1 §6.2). A row's reason is the rule's; a shape whose description names more
 * (the option, the scheme, the clashing names) keeps that description beside the row.
 *
 * @remarks
 * The evidence is what the code records of each: a shape the code says no pinned Go SDK shows (the
 * task 440 and 463 surveys) is `unseen`; a missing or contradictory config value is
 * `notApplicable`; the rest record no survey.
 */
export const goClientRefusalRows = {
  packageName: toGoRefusalRow(
    'a Go package name that is a Go identifier',
    'targets.go.package_name must be set to a Go identifier',
    ShapeEvidence.notApplicable,
  ),
  modulePath: toGoRefusalRow(
    'a module path: set module_path, go_module_path_override or production_repo',
    'a Go module path must be set with module_path, go_module_path_override or production_repo',
    ShapeEvidence.notApplicable,
  ),
  clientName: toGoRefusalRow(
    'a client name that is no exported Go identifier',
    'the client name must be an exported Go identifier',
    ShapeEvidence.notApplicable,
  ),
  surfaceSelection: toGoRefusalRow(
    'a surface option value that names no written surface',
    'this enable_v2 or code_style value is not supported',
    ShapeEvidence.unsurveyed,
  ),
  indicesArrayFormat: toGoRefusalRow(
    'the indices query array format on v2, whose runtime encoder panics',
    'the indices query array format is not supported with the v2 Go surface',
    ShapeEvidence.unsurveyed,
  ),
  clientMethod: toGoRefusalRow(
    'a client method',
    'methods on the client itself are not supported',
    ShapeEvidence.unsurveyed,
  ),
  optionNameTaken: toGoRefusalRow(
    "a client option whose name the runtime's RequestConfig or option package already takes",
    'a client option named like a member of the Go runtime is not supported',
    ShapeEvidence.unsurveyed,
  ),
  optionNotString: toGoRefusalRow(
    'a client option of a non-string type',
    'client options that are not strings are not supported',
    ShapeEvidence.unsurveyed,
  ),
  clientFunctionName: toGoRefusalRow(
    'client functions both written under one Go name',
    'two client functions would have the same Go name',
    ShapeEvidence.notApplicable,
  ),
  environment: toGoRefusalRow(
    'a client without a fixed first environment',
    'the first environment must be a URL with no variables',
    ShapeEvidence.unsurveyed,
  ),
  optionDefault: toGoRefusalRow(
    'a client option default value, which no pinned Stainless Go SDK shows',
    'client options with a default value are not supported',
    ShapeEvidence.unseen,
    goPhase3Owner,
  ),
  optionServerVariable: toGoRefusalRow(
    'a client option server variable, which no pinned Stainless Go SDK shows',
    'client options that fill a server variable are not supported',
    ShapeEvidence.unseen,
    goPhase3Owner,
  ),
  omittedStainlessHeaders: toGoRefusalRow(
    'omitted Stainless headers, which no pinned Stainless Go SDK shows',
    'omit_stainless_headers is not supported',
    ShapeEvidence.unseen,
    goPhase3Owner,
  ),
  digestScheme: toGoRefusalRow(
    'a digest scheme',
    'digest authentication is not supported',
    ShapeEvidence.unseen,
  ),
  cookieApiKey: toGoRefusalRow(
    'an API key in a cookie',
    'API keys sent in a cookie are not supported',
    ShapeEvidence.unseen,
  ),
  misplacedAuthKey: toGoRefusalRow(
    'x-stainless-auth applies to http schemes only (scheme_keyword) and to basic only (disable_base64)',
    'an x-stainless-auth key does not apply to this security scheme',
    ShapeEvidence.unseen,
  ),
  duplicateCredentialOption: toGoRefusalRow(
    'two options supply one credential, and the last applied would win',
    'two client options supply the same credential',
    ShapeEvidence.unseen,
  ),
  sharedCredentialPlacement: toGoRefusalRow(
    'a credential placement another scheme also writes',
    'two security schemes would send the same credential',
    ShapeEvidence.notApplicable,
  ),
  missingCredentialOption: toGoRefusalRow(
    'operations that require credentials no client option supplies',
    'some operations need credentials no client option supplies; bind a client option to each scheme named here with client_settings.opts.<name>.auth: { security_scheme: <scheme> }',
    ShapeEvidence.notApplicable,
  ),
  methodNameCollision: toGoRefusalRow(
    'methods both written under one Go name',
    'two methods of the resource would have the same Go name',
    ShapeEvidence.unseen,
  ),
  standaloneSubresource: toGoRefusalRow(
    'a standalone API sub-resource',
    'standalone API sub-resources are not supported',
    ShapeEvidence.unseen,
  ),
  customResource: toGoRefusalRow(
    'a custom resource',
    'custom resources are not supported',
    ShapeEvidence.unsurveyed,
  ),
  webhookMethods: toGoRefusalRow(
    'webhook-unwrap methods, which no pinned v2 SDK shows and whose one v1 instance needs standard-webhooks seeded',
    'webhook-unwrap methods are not supported',
    ShapeEvidence.unseen,
    goPhase3Owner,
  ),
  webSocketMethod: toGoRefusalRow(
    'a WebSocket method, which no pinned SDK shows',
    'WebSocket methods are not supported',
    ShapeEvidence.unseen,
    goPhase3Owner,
  ),
  v1Streaming: toGoRefusalRow(
    'streaming on v1, which no pinned v1 Go SDK shows',
    'streaming methods are not supported with the v1 Go surface',
    ShapeEvidence.unseen,
    goPhase3Owner,
  ),
  streamingForm: toGoRefusalRow(
    'a streaming method in a form the writer does not write',
    'this form of streaming method is not supported',
    ShapeEvidence.unsurveyed,
  ),
  nameCollision: toGoRefusalRow(
    'a Go name declared twice in one package or type',
    'two parts of the SDK would have the same Go name',
    ShapeEvidence.notApplicable,
  ),
  renameResponseModel: toGoRefusalRow(
    'x-stainless-go-rename-response-model',
    'x-stainless-go-rename-response-model is not supported',
    ShapeEvidence.unseen,
    goPhase3Owner,
  ),
};
