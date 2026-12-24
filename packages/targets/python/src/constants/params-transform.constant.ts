import { ParameterLocation, RequestEncoding } from '@stainlex/sdk-model';

import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonArgument } from '../interfaces/i-python-argument.js';
import type { IPythonWholeBody } from '../interfaces/i-python-whole-body.js';
import type { IResourceMethodParts } from '../interfaces/i-resource-method-parts.js';
import type { IResourceStreamParts } from '../interfaces/i-resource-stream-parts.js';
import type { ISentArguments } from '../interfaces/i-sent-arguments.js';
import { pythonImports } from './python-imports.constant.js';

/**
 * Writes the params transform of the keyword arguments a method sends in one location:
 * `maybe_transform({...}, x_params.XParams)` (`O resources/arrival_and_departure.py:78-97@b90fe1f`),
 * awaited through `async_maybe_transform` in an awaited async twin
 * (`I resources/embeddings.py:194-196@12b6674`); for a streaming method, the type picked by the
 * discriminator (`A resources/completions.py:395-410@40155da`); `body` itself for a multipart upload,
 * a raw upload's query fields as a dict like any other (task 1433, UNCONFIRMED, U-52); a body
 * sent whole itself, by the params type or, for an array, by its own annotation
 * (`H resources/workspaces/sessions/peers.py:149,238@9be4f05`, task 1324). A keyword
 * path parameter travels in the path alone, as its location is `path`.
 *
 * @param parts - the method.
 * @param stream - the stream a param switches on, or `null`.
 * @param isAwaited - whether the call is awaited: the async twin's, unless it is paginated.
 * @param sent - the arguments sent in the body or the query, and the body sent whole among them.
 * @returns the transform, empty when the method sends no keyword argument there.
 */
function renderParamsTransform(
  parts: IResourceMethodParts,
  stream: IResourceStreamParts | null,
  isAwaited: boolean,
  sent: ISentArguments,
): IPythonAnnotation {
  const paramsType = toParamsTypeAnnotation(parts, stream);
  const isOwnTransform = sent.wholeBody !== null && sent.wholeBody.transformAnnotation !== null;
  if (sent.arguments.length === 0 || (paramsType.text === '' && !isOwnTransform)) {
    return { text: '', imports: [] };
  }
  const transformName = isAwaited ? 'await async_maybe_transform' : 'maybe_transform';
  const transformImport = isAwaited
    ? pythonImports.asyncMaybeTransform
    : pythonImports.maybeTransform;
  const target = toTransformTarget(parts, sent, paramsType);
  return {
    text: `${transformName}(${target.text})`,
    imports: [transformImport, ...target.imports],
  };
}

/**
 * The params type a transform is given, or the one the discriminator picks: empty text when the
 * method has no params module, as for an array body sent whole alone, which is transformed by its own
 * annotation (task 1435).
 *
 * @param parts - the method.
 * @param stream - the stream a param switches on, or `null`.
 * @returns the type and its import; empty text and no import when there is none.
 */
function toParamsTypeAnnotation(
  parts: IResourceMethodParts,
  stream: IResourceStreamParts | null,
): IPythonAnnotation {
  const { paramsModuleImport, paramsTypeName } = parts;
  if (paramsModuleImport === null || paramsTypeName === null) {
    return { text: '', imports: [] };
  }
  const module = paramsModuleImport.name;
  const text =
    stream === null
      ? `${module}.${paramsTypeName}`
      : `${module}.${stream.streamingParamsTypeName} if ${stream.discriminator} else ${module}.${stream.nonStreamingParamsTypeName}`;
  return { text, imports: [paramsModuleImport] };
}

/**
 * What a transform is given: the value and the type it is transformed by. A body sent whole is
 * itself, by its own annotation for an array, else by the params type; the other arguments are a
 * dict of them, or `body` for a multipart upload, by the params type.
 *
 * @param parts - the method.
 * @param sent - the arguments sent in one location.
 * @param paramsType - the params type, or the one the discriminator picks, and its import.
 * @returns the two arguments' text, and the imports they need.
 */
function toTransformTarget(
  parts: IResourceMethodParts,
  sent: ISentArguments,
  paramsType: IPythonAnnotation,
): IPythonAnnotation {
  const { wholeBody } = sent;
  const arrayAnnotation = wholeBody?.transformAnnotation ?? null;
  if (wholeBody !== null && arrayAnnotation !== null) {
    return { text: `${wholeBody.name}, ${arrayAnnotation.text}`, imports: arrayAnnotation.imports };
  }
  const entries = sent.arguments.map(({ name }) => `${JSON.stringify(name)}: ${name}`).join(', ');
  const transformed = sent.isMultipart ? 'body' : (wholeBody?.name ?? `{${entries}}`);
  return { text: `${transformed}, ${paramsType.text}`, imports: paramsType.imports };
}

/**
 * Writes a method's body transform, then its query transform (`renderParamsTransform`), each over
 * the method's one params type.
 *
 * @remarks
 * A method that sends both query and body arguments has both: the body one is the call's `body=`,
 * the query one the last argument of its `make_request_options(...)`, each a dict of its own
 * location's arguments transformed by the same params type
 * (`H resources/workspaces/sessions/messages.py:229-243@9be4f05`). H shows the pair on paginated
 * calls only, which transform without awaiting; a call that is not paginated composes it with the
 * awaited form above (UNCONFIRMED).
 *
 * @param parts - the method.
 * @param stream - the stream a param switches on, or `null`.
 * @param isAwaited - whether the call is awaited: the async twin's, unless it is paginated.
 * @param wholeBody - the body sent whole, or `null` (`findWholeBodyArgument`, task 1324).
 * @returns the body transform and the query transform, each empty when nothing travels there.
 */
export function renderParamsTransforms(
  parts: IResourceMethodParts,
  stream: IResourceStreamParts | null,
  isAwaited: boolean,
  wholeBody: IPythonWholeBody | null,
): [IPythonAnnotation, IPythonAnnotation] {
  const sentIn = (location: ParameterLocation): readonly IPythonArgument[] =>
    parts.keywordArguments.filter((argument) => argument.location === location);
  return [
    renderParamsTransform(parts, stream, isAwaited, {
      arguments: sentIn(ParameterLocation.body),
      wholeBody,
      isMultipart: parts.upload?.encoding === RequestEncoding.multipart,
    }),
    renderParamsTransform(parts, stream, isAwaited, {
      arguments: sentIn(ParameterLocation.query),
      wholeBody: null,
      isMultipart: false,
    }),
  ];
}
