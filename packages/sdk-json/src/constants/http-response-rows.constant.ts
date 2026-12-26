import {
  findSuccessStatus,
  type IDocumentedSchemas,
  type IErrorResponseModel,
  type IMethodModel,
  ResponseKind,
} from '@stainlex/sdk-model';

import type { IHttpResponseRow } from '../interfaces/i-http-response-row.js';
import { toHttpTypeText } from './http-type-text.constant.js';

/** What is written of a response that has no JSON type. */
const bodyTexts: ReadonlyMap<ResponseKind, string> = new Map([
  [ResponseKind.binary, 'file'],
  [ResponseKind.text, 'string'],
]);

/** What is written of a response without a body. */
const noBodyText = 'no body';

/**
 * Lists what the server responds with: its body as it is sent, and the stream it can send instead.
 *
 * @param method - the method.
 * @param documentedSchemas - types the schemas no SDK writes, such as an envelope.
 * @returns one row for each; none when the method declares neither a success nor a `default` response.
 */
export function listResponses(
  method: IMethodModel,
  documentedSchemas: IDocumentedSchemas,
): IHttpResponseRow[] {
  const { streaming, unconfiguredEventStream, undecidedResponse } = method;
  if (undecidedResponse !== null) {
    return [toUndecidedRow(undecidedResponse, documentedSchemas)];
  }
  const status = findSuccessStatus(method.responseStatuses);
  const stream = streaming ?? unconfiguredEventStream;
  const mediaType = method.responseMediaType ?? undefined;
  if (stream === null) {
    return listBodies(method, documentedSchemas, status);
  }
  const { eventType, paramDiscriminator } = stream;
  const row = { typeText: `stream of ${toHttpTypeText(eventType)}`, type: eventType, status };
  return paramDiscriminator === null
    ? [{ ...row, mediaType }]
    : [...listBodies(method, documentedSchemas, status), { ...row, mediaType: undefined }];
}

/** Lists the body of a response that is no stream, one without a body among them; none when no success is declared. */
function listBodies(
  method: IMethodModel,
  documentedSchemas: IDocumentedSchemas,
  status: string | undefined,
): IHttpResponseRow[] {
  const { responseEnvelopePointer, responseKind, responseMediaType } = method;
  const type =
    responseEnvelopePointer === null
      ? method.responseType
      : documentedSchemas.buildType(responseEnvelopePointer);
  if (type === null && status === undefined) {
    return [];
  }
  const bodyText = responseMediaType === null ? noBodyText : (bodyTexts.get(responseKind) ?? 'any');
  const typeText = type === null ? bodyText : toHttpTypeText(type);
  return [{ typeText, type, status, mediaType: responseMediaType ?? undefined }];
}

/** Describes a `default` response that may be the success. */
function toUndecidedRow(
  { status, mediaType, description, schemaPointer }: IErrorResponseModel,
  documentedSchemas: IDocumentedSchemas,
): IHttpResponseRow {
  const type = schemaPointer === null ? null : documentedSchemas.buildType(schemaPointer);
  const bodyText = mediaType === null ? noBodyText : 'any';
  return {
    typeText: type === null ? bodyText : toHttpTypeText(type),
    type,
    status,
    mediaType: mediaType ?? undefined,
    docstring: description ?? undefined,
  };
}
