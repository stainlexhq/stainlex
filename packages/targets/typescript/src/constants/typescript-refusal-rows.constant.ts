import {
  type IRefusalRegistryEntry,
  listRegistryEntries,
  type IUnwritableShapeRow,
  ShapeEvidence,
  testValueShapeRows,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';

import { typeScriptMcpRefusalRows } from './typescript-mcp-refusal-rows.constant.js';

/**
 * The TypeScript refusal registry (task 1312, design v1 §6.2): one row per kind of shape the writer
 * cannot write yet, with its user phrase, its internal reason, its evidence status, and the feature
 * and the milestone in the phase 1 plan that teaches the writer it (design §3B, §3C).
 *
 * @remarks
 * Declared once, so every `Unsupported/NotYetWritten` of one kind names the same owner and phrase.
 * A kind the code calls UNCONFIRMED for want of a source is `unseen`; a contradiction in the user's
 * own spec or config is `notApplicable`; every other kind has no recorded evidence survey. An owner the
 * plan does not pin (the HTTP verbs, the media types, the layout collisions, the client member
 * collisions, a type nested past `typeNestingLimit`) is the
 * closest feature page's, UNCONFIRMED (D38). Since M2b task 69, a JSON Lines request body that is not NDJSON waits for M3
 * (M2-Q22), and an `x-stainless-only` conflict between generated targets for phase 2 (MB-5). Since
 * M2b task 73 streaming methods are written; the forms it does not write wait for M3 (UNCONFIRMED,
 * the plan pins no owner for them). A Param form name another type already has (TS-2) waits for
 * phase 2 under F7 (OD-58.2). The three WebSocket kinds (a path parameter, an event shape the model's
 * documented event skip leaves, a type name another type already has) wait for phase 2 under F14,
 * as the webhook and Param name clash kinds do (M3 task 232, D86): no source shows how a path value
 * reaches a WebSocket class, how Stainless names or numbers a clashing event type, or what it writes
 * for a discriminator TypeScript leaves out. No kind names M2 any longer (M2c task 116): the TS-4 kinds (an HTTP verb,
 * a reserved or reused local name, a duplicate params field, an intersection, an alias cycle, a
 * hidden or excluded model, a file path or client member collision, a type nested too deep, an
 * index signature no widening satisfies) wait for F21, a `typescript` naming override for F7 and a
 * file inside a declared model for F15, all phase 2 (UNCONFIRMED, D38). The cloudforce-one
 * `FieldDefinition.element` (`additionalProperties: true` beside an `allOf` of its own recursive
 * `$ref`, 9 Cloudflare findings) is the evidence for the index signature kind: the pinned read holds
 * no reference form for it (OD-60).
 */
export const typeScriptRefusalRows: Readonly<Record<UnwritableShapeKind, IUnwritableShapeRow>> = {
  [UnwritableShapeKind.jsonBodyWithoutFields]: {
    kind: UnwritableShapeKind.jsonBodyWithoutFields,
    userPhrase: 'JSON request bodies with no fields are not supported',
    reason: 'a JSON request body that yields no body parameter',
    owner: 'F19 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.fileInDeclaredModel]: {
    kind: UnwritableShapeKind.fileInDeclaredModel,
    userPhrase: 'files inside a declared model of a multipart body are not supported',
    reason: 'a multipart body that reaches a declared model holding a file',
    owner: 'F15 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.httpMethod]: {
    kind: UnwritableShapeKind.httpMethod,
    userPhrase: 'this HTTP method is not supported',
    reason: 'an HTTP verb the client has no helper for',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.nonJsonRequestBody]: {
    kind: UnwritableShapeKind.nonJsonRequestBody,
    userPhrase: 'JSON Lines request bodies that are not NDJSON are not supported',
    reason: 'a request body no encoding writes',
    owner: 'F15 (M3)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.paginatedMultipartBody]: {
    kind: UnwritableShapeKind.paginatedMultipartBody,
    userPhrase: 'paginated methods with a multipart body are not supported',
    reason: 'a paginated method whose request body is multipart',
    owner: 'F15 (M3)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.excludedMediaType]: {
    kind: UnwritableShapeKind.excludedMediaType,
    userPhrase: 'its request media type is one x-stainless-only keeps from this SDK',
    reason: 'a chosen request media type x-stainless-only keeps from the target',
    owner: 'F15 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.excludedResponseMediaType]: {
    kind: UnwritableShapeKind.excludedResponseMediaType,
    userPhrase: 'its response media type is one x-stainless-only keeps from this SDK',
    reason: 'a chosen response media type x-stainless-only keeps from the target',
    owner: 'F15 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.namingOverride]: {
    kind: UnwritableShapeKind.namingOverride,
    userPhrase: 'this x-stainless-naming override is not supported',
    reason: 'an x-stainless-naming override the writer does not honour',
    owner: 'F7 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.paramsLocation]: {
    kind: UnwritableShapeKind.paramsLocation,
    userPhrase: 'params sent in a header or a cookie are not supported',
    reason: 'params sent in a header or a cookie',
    owner: 'F19 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.unsafeLocalName]: {
    kind: UnwritableShapeKind.unsafeLocalName,
    userPhrase: 'a parameter name is reserved or already used',
    reason: 'a params field or argument whose local name is reserved or taken',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.duplicateParamsField]: {
    kind: UnwritableShapeKind.duplicateParamsField,
    userPhrase: 'two parameters have the same name',
    reason: 'two params fields of one name',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.intersection]: {
    kind: UnwritableShapeKind.intersection,
    userPhrase: 'allOf parts that declare one property with different types are not supported',
    reason: 'an allOf whose parts declare one property with different types',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.indexSignatureConflict]: {
    kind: UnwritableShapeKind.indexSignatureConflict,
    userPhrase: 'additional properties that conflict with the other properties are not supported',
    reason: 'an index signature no widening satisfies',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.unseen,
  },
  [UnwritableShapeKind.aliasCycle]: {
    kind: UnwritableShapeKind.aliasCycle,
    userPhrase: 'type aliases that refer to each other in a cycle are not supported',
    reason: 'declared models written as type aliases of each other in a cycle',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.hiddenModel]: {
    kind: UnwritableShapeKind.hiddenModel,
    userPhrase: 'a nested type would hide a model of the same name',
    reason: 'a nested type that would hide a model of the same name',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.excludedModelUsed]: {
    kind: UnwritableShapeKind.excludedModelUsed,
    userPhrase: 'a type uses a model that is excluded from this SDK',
    reason: 'a written type that uses a model the target leaves out',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.contentSerialisedParameter]: {
    kind: UnwritableShapeKind.contentSerialisedParameter,
    userPhrase: 'parameters serialised with content are not supported',
    reason: 'a query or path parameter serialised with content',
    owner: 'F19 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.pathParameterType]: {
    kind: UnwritableShapeKind.pathParameterType,
    userPhrase: 'list and object path parameters are not supported',
    reason: 'a path parameter that is a list or an object',
    owner: 'F19 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.headerParameterType]: {
    kind: UnwritableShapeKind.headerParameterType,
    userPhrase: 'header parameters with no type or an object type are not supported',
    reason: 'a header parameter toString() cannot send',
    owner: 'F19 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.customResource]: {
    kind: UnwritableShapeKind.customResource,
    userPhrase: 'custom resources are not supported',
    reason: 'a custom: true resource',
    owner: 'F37 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.filePathCollision]: {
    kind: UnwritableShapeKind.filePathCollision,
    userPhrase: 'two parts of the SDK would be written to one file',
    reason: 'two things the target would write to one file',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.clientMemberCollision]: {
    kind: UnwritableShapeKind.clientMemberCollision,
    userPhrase: 'a name is already taken by another member of the client',
    reason: 'a client method or resource named like another client member',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.unsupportedSecurityScheme]: {
    kind: UnwritableShapeKind.unsupportedSecurityScheme,
    userPhrase: 'this security scheme is not supported',
    reason: 'a security scheme whose credentials the target cannot send',
    owner: 'F11 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.misplacedAuthKey]: {
    kind: UnwritableShapeKind.misplacedAuthKey,
    userPhrase: 'an x-stainless-auth key does not apply to this security scheme',
    reason: 'an x-stainless-auth key on a scheme it does not apply to',
    owner: 'F11 (phase 2)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.missingCredentialOption]: {
    kind: UnwritableShapeKind.missingCredentialOption,
    userPhrase: 'some operations need credentials no client option supplies',
    reason: 'operations that need credentials no client option supplies',
    owner: 'F11 (phase 2)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.authBoundTransport]: {
    kind: UnwritableShapeKind.authBoundTransport,
    userPhrase: 'a credential option is also sent somewhere its security scheme does not send it',
    reason: 'a scheme-bound option whose transport sends it elsewhere',
    owner: 'F11 (phase 2)',
    evidence: ShapeEvidence.unseen,
  },
  [UnwritableShapeKind.duplicateAuthHeader]: {
    kind: UnwritableShapeKind.duplicateAuthHeader,
    userPhrase: 'two security schemes would send the same header',
    reason: 'two security schemes that write the same header',
    owner: 'F11 (phase 2)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.nonStringEnvironmentOption]: {
    kind: UnwritableShapeKind.nonStringEnvironmentOption,
    userPhrase: 'non-string client options read from an environment variable are not supported',
    reason: 'a non-string client option that reads an environment variable',
    owner: 'F10 (phase 2)',
    evidence: ShapeEvidence.unseen,
  },
  [UnwritableShapeKind.protocolRelativeEnvironment]: {
    kind: UnwritableShapeKind.protocolRelativeEnvironment,
    userPhrase: 'environment URLs that start with // are not supported',
    reason: 'an environment whose URL is protocol-relative',
    owner: 'F10 (phase 2)',
    evidence: ShapeEvidence.unseen,
  },
  [UnwritableShapeKind.pathTransportTypeMismatch]: {
    kind: UnwritableShapeKind.pathTransportTypeMismatch,
    userPhrase: 'a client option cannot fill a path parameter of another type',
    reason: 'a client option filling a path parameter of a type its own cannot be assigned to',
    owner: 'F10 (phase 2)',
    evidence: ShapeEvidence.unseen,
  },
  [UnwritableShapeKind.nestingDepth]: {
    kind: UnwritableShapeKind.nestingDepth,
    userPhrase: 'types nested this deeply are not supported',
    reason: 'object types nested deeper than the formatter formats',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.unsatisfiableComposition]: testValueShapeRows.unsatisfiableComposition,
  [UnwritableShapeKind.emptyUnion]: {
    kind: UnwritableShapeKind.emptyUnion,
    userPhrase: 'a union has every variant excluded from this SDK',
    reason: 'a union whose every variant is excluded, where nothing can be omitted',
    owner: 'F21 (phase 2)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.testValue]: testValueShapeRows.testValue,
  [UnwritableShapeKind.webSocketPathParameter]: {
    kind: UnwritableShapeKind.webSocketPathParameter,
    userPhrase: 'WebSocket methods with path parameters are not supported',
    reason: 'a WebSocket method whose path has path parameters',
    owner: 'F14 (phase 2)',
    evidence: ShapeEvidence.unseen,
  },
  [UnwritableShapeKind.webSocketEventShape]: {
    kind: UnwritableShapeKind.webSocketEventShape,
    userPhrase: 'WebSocket events or queries of this shape are not supported',
    reason: 'a WebSocket method whose events or query the connection class cannot be typed with',
    owner: 'F14 (phase 2)',
    evidence: ShapeEvidence.unseen,
  },
  [UnwritableShapeKind.webSocketTypeNameClash]: {
    kind: UnwritableShapeKind.webSocketTypeNameClash,
    userPhrase: 'a WebSocket event or query type name is already taken by another type',
    reason: 'a WebSocket event or query type name another type has',
    owner: 'F14 (phase 2)',
    evidence: ShapeEvidence.unseen,
  },
  [UnwritableShapeKind.streamingMethodShape]: {
    kind: UnwritableShapeKind.streamingMethodShape,
    userPhrase: 'this form of streaming method is not supported',
    reason: 'a streaming method in a form the writer does not write',
    owner: 'F14 (phase 2)',
    evidence: ShapeEvidence.unsurveyed,
  },
  [UnwritableShapeKind.webhookKeyOptionType]: {
    kind: UnwritableShapeKind.webhookKeyOptionType,
    userPhrase: 'a webhook key option must be a string',
    reason: 'a webhook-unwrap method whose key option is not a string',
    owner: 'F17 (phase 2)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.webhookEventTypeNameClash]: {
    kind: UnwritableShapeKind.webhookEventTypeNameClash,
    userPhrase: 'a webhook event type name is already taken by another type',
    reason: 'a webhook event type name another type has',
    owner: 'F17 (phase 2)',
    evidence: ShapeEvidence.unseen,
  },
  [UnwritableShapeKind.paramVariantTypeNameClash]: {
    kind: UnwritableShapeKind.paramVariantTypeNameClash,
    userPhrase: "the name of a model's Param form is already taken by another type",
    reason: 'a Param form name another type has',
    owner: 'F7 (phase 2)',
    evidence: ShapeEvidence.unseen,
  },
  // Never raised by TypeScript: the Python and Go writers' kind (M5a task 417, M5b task 460), named
  // here because the table covers every kind.
  [UnwritableShapeKind.notYetWritten]: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase: 'this shape is not supported',
    reason: 'a shape the Python or Go writer does not write',
    owner: 'F22 (M5)',
    evidence: ShapeEvidence.unsurveyed,
  },
  ...typeScriptMcpRefusalRows,
};

/**
 * The TypeScript refusal registry for the support matrix (task 1370): each kind's row with its
 * stable id, `kind.<kind>`, in kind order, then the MCP server's rows, `mcpServer.<kind>` (M9 task 760).
 */
export const typeScriptRefusalRegistry: readonly IRefusalRegistryEntry[] = [
  ...listRegistryEntries('kind', typeScriptRefusalRows).filter(
    ({ row }) => !Object.hasOwn(typeScriptMcpRefusalRows, row.kind),
  ),
  ...listRegistryEntries('mcpServer', typeScriptMcpRefusalRows),
];
