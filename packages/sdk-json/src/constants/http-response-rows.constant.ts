import {
  findSuccessStatus,
  type IDocumentedSchemas,
  type IErrorResponseModel,
  type IMethodModel,
  ResponseKind,
  toResponseKind,
} from '@stainlex/sdk-model';

import type { IHttpResponseRow } from '../interfaces/i-http-response-row.js';
import { toHttpTypeText } from './http-type-text.constant.js';
import { listOtherMediaTypes } from './other-media-types.constant.js';

/** What is written of a response that has no JSON type. */
const bodyTexts: ReadonlyMap<ResponseKind, string> = new Map([
  [ResponseKind.binary, 'file'],
  [ResponseKind.text, 'string'],
]);

/** What is written of a response without a body. */
const noBodyText = 'no body';

/**
 * Lists what the server responds with: its success as it is sent, the stream it can send instead, then every other
 * success and redirect. Errors are listed apart.
 *
 * @param method - the method.
 * @param documentedSchemas - types the schemas no SDK writes, such as an envelope.
 * @returns one row for each; none when the method declares only errors.
 */
export function listResponses(
  method: IMethodModel,
  documentedSchemas: IDocumentedSchemas,
): IHttpResponseRow[] {
  return [
    ...listSuccess(method, documentedSchemas),
    ...method.otherResponses.map((response) => toOtherRow(response, documentedSchemas)),
  ];
}

/** Lists the success the SDKs write, and the stream a call can ask for in its place. */
function listSuccess(
  method: IMethodModel,
  documentedSchemas: IDocumentedSchemas,
): IHttpResponseRow[] {
  const { streaming, unconfiguredEventStream } = method;
  const status = findSuccessStatus(method.responseStatuses);
  const stream = streaming ?? unconfiguredEventStream;
  const mediaType = method.responseMediaType ?? undefined;
  if (stream === null) {
    return listBodies(method, documentedSchemas, status);
  }
  const { eventType, paramDiscriminator } = stream;
  const row = {
    typeText: `stream of ${toHttpTypeText(eventType)}`,
    type: eventType,
    status,
    otherMediaTypes: undefined,
  };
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
  return [
    {
      typeText,
      type,
      status,
      mediaType: responseMediaType ?? undefined,
      otherMediaTypes: listOtherMediaTypes(method.responseMediaTypes, responseMediaType),
    },
  ];
}

/** Describes a response beside the success: another success, a redirect, or a `default` that may be the success. */
function toOtherRow(
  { status, mediaType, mediaTypes, description, schemaPointer }: IErrorResponseModel,
  documentedSchemas: IDocumentedSchemas,
): IHttpResponseRow {
  const type = schemaPointer === null ? null : documentedSchemas.buildType(schemaPointer);
  const bodyText =
    mediaType === null ? noBodyText : (bodyTexts.get(toResponseKind(mediaType, false)) ?? 'any');
  return {
    typeText: type === null ? bodyText : toHttpTypeText(type),
    type,
    status,
    mediaType: mediaType ?? undefined,
    otherMediaTypes: listOtherMediaTypes(mediaTypes, mediaType),
    docstring: description ?? undefined,
  };
}
