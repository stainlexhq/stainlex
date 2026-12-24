import { ShapeEvidence } from '@stainlex/writer-kit';

import { toPythonRefusalRow } from './python-target.constant.js';

/**
 * The Python refusal registry's rows for a method, its parameters, its body, its pagination and
 * its stream (task 1312, design v1 §6.2): the method rules and the reasons the method writers throw
 * on, which the scope check runs (task 410).
 *
 * @remarks
 * The evidence is what the code records, and task 1310's evidence table (`reference-sdks-v3.md`):
 * the body sent whole (H `peers.py:112-238@9be4f056`) is `seen`, and its map and array forms are
 * written since task 1324; H's nullable model body, which H spreads into the model's fields
 * (`H resources/workspaces/workspaces.py:135-183@9be4f056`), reaches the writer as those fields
 * since the SDK model reads it as the model (task 1324 follow-up). What the row still refuses, a
 * positional one or one of another type, has no survey recorded.
 * The non-string path parameter (U-1, gcore-python `app_id: int`) is written since task 1320; what
 * its two rows still refuse, a path parameter that is no scalar, no survey recorded. The parameter
 * name clash (U-5) of a path parameter and a body field is written since task 1323; the names that
 * still clash, those of two other parameters, have no survey recorded.
 */
export const pythonMethodRefusalRows = {
  alias: toPythonRefusalRow('an alias', 'aliases are not supported', ShapeEvidence.unsurveyed),
  maxRetriesDefault: toPythonRefusalRow(
    'a max_retries request default',
    'a max_retries request default on a method is not supported',
    ShapeEvidence.unseen,
  ),
  unmodelledShapes: toPythonRefusalRow(
    'unmodelled shapes',
    'some of its request or response shapes are not supported',
    ShapeEvidence.unsurveyed,
  ),
  responseModelExcluded: toPythonRefusalRow(
    'a response model excluded from Python',
    'its response model is excluded from this SDK',
    ShapeEvidence.notApplicable,
  ),
  parameterLocation: toPythonRefusalRow(
    'a header or cookie parameter',
    'header and cookie parameters of this kind are not supported',
    ShapeEvidence.unsurveyed,
  ),
  positionalParameter: toPythonRefusalRow(
    'positional, and no scalar path parameter',
    'positional path parameters that are not a string, integer, number or boolean are not supported',
    ShapeEvidence.unsurveyed,
  ),
  pathParameterType: toPythonRefusalRow(
    'a path parameter that is neither positional nor a scalar',
    'path parameters that are not a string, integer, number or boolean are not supported',
    ShapeEvidence.unsurveyed,
  ),
  parameterNameTaken: toPythonRefusalRow(
    'the Python name of another parameter, but for a path parameter and a body field',
    'two parameters with the same Python name are not supported',
    ShapeEvidence.unsurveyed,
  ),
  wireNameSeparator: toPythonRefusalRow(
    'a wire name with a dot or a hyphen',
    'parameter names with a dot or a hyphen are not supported',
    ShapeEvidence.unsurveyed,
  ),
  sentDefault: toPythonRefusalRow(
    'a default sent by x-stainless-useDefault, which no pinned Python SDK shows',
    'defaults sent by x-stainless-useDefault are not supported',
    ShapeEvidence.unseen,
  ),
  requestOptionName: toPythonRefusalRow(
    'a parameter named like a request option',
    'a parameter named like a request option is not supported',
    ShapeEvidence.unseen,
  ),
  keywordArgumentsWithoutParams: toPythonRefusalRow(
    'keyword arguments with no params type',
    'keyword arguments with no params type are not supported',
    ShapeEvidence.unsurveyed,
  ),
  headerParameterCount: toPythonRefusalRow(
    'two header parameters, which no pinned SDK shows',
    'more than one header parameter is not supported',
    ShapeEvidence.unseen,
  ),
  queryAndBody: toPythonRefusalRow(
    'query and body parameters together',
    'query and body parameters on one method are not supported',
    ShapeEvidence.unsurveyed,
  ),
  httpVerb: toPythonRefusalRow(
    'an HTTP verb the resource base does not bind',
    'this HTTP method is not supported',
    ShapeEvidence.unsurveyed,
  ),
  responseNotModel: toPythonRefusalRow(
    'a response that is not a declared model',
    'a response that is not a declared model is not supported',
    ShapeEvidence.unsurveyed,
  ),
  pathPlaceholder: toPythonRefusalRow(
    'a path placeholder no path parameter fills',
    'every placeholder in the path needs a path parameter',
    ShapeEvidence.notApplicable,
  ),
  uploadBesideStream: toPythonRefusalRow(
    'an upload beside a stream',
    'an upload on a streaming method is not supported',
    ShapeEvidence.unsurveyed,
  ),
  bodyMediaType: toPythonRefusalRow(
    'a body with no media type',
    'a request body with no media type is not supported',
    ShapeEvidence.notApplicable,
  ),
  bodyEncoding: toPythonRefusalRow(
    'a request body encoding no pinned Python SDK shows',
    'this request body encoding is not supported',
    ShapeEvidence.unseen,
  ),
  optionalNdjsonBody: toPythonRefusalRow(
    'an optional ndjson request body',
    'an optional NDJSON request body is not supported',
    ShapeEvidence.unsurveyed,
  ),
  rawBodyParameter: toPythonRefusalRow(
    'a raw request body with no positional body parameter',
    'a raw request body with no body parameter is not supported',
    ShapeEvidence.unsurveyed,
  ),
  responseMediaType: toPythonRefusalRow(
    'a response with no media type',
    'a response with no media type is not supported',
    ShapeEvidence.notApplicable,
  ),
  renamedFileField: toPythonRefusalRow(
    'a multipart file field renamed in Python',
    'a multipart file field renamed in Python is not supported',
    ShapeEvidence.unsurveyed,
  ),
  multipartBodyField: toPythonRefusalRow(
    'a multipart field named body',
    'a multipart field named body is not supported',
    ShapeEvidence.unsurveyed,
  ),
  multipartJsonPart: toPythonRefusalRow(
    'a multipart part sent as JSON, which the writer does not write yet',
    'multipart parts sent as JSON are not supported',
    ShapeEvidence.unsurveyed,
  ),
  multipartWithoutFile: toPythonRefusalRow(
    'a multipart body with no file',
    'a multipart body with no file is not supported',
    ShapeEvidence.unsurveyed,
  ),
  nestedFile: toPythonRefusalRow(
    'a file inside an object, which no pinned SDK shows',
    'a file inside an object is not supported',
    ShapeEvidence.unseen,
  ),
  streamingDiscriminator: toPythonRefusalRow(
    'a streaming discriminator that is no boolean param under its own name',
    'a streaming switch that is not a boolean parameter is not supported',
    ShapeEvidence.unsurveyed,
  ),
  noParamsType: toPythonRefusalRow(
    'no params type',
    'a method with no params type is not supported',
    ShapeEvidence.unsurveyed,
  ),
  bodySentWhole: toPythonRefusalRow(
    'a body sent whole, but for a non-nullable map in the params object or a non-nullable array',
    'request bodies sent whole other than a non-nullable map or array are not supported',
    ShapeEvidence.seen,
  ),
  bodyComposition: toPythonRefusalRow(
    'a body composing declared models',
    'a request body composing declared models is not supported',
    ShapeEvidence.unsurveyed,
  ),
  bodySpread: toPythonRefusalRow(
    'a body spread over its variants',
    'a request body spread over its variants is not supported',
    ShapeEvidence.unsurveyed,
  ),
  paramsTypeName: toPythonRefusalRow(
    'a params_type_name other than the params type',
    'a params_type_name other than the params type is not supported',
    ShapeEvidence.unsurveyed,
  ),
  softRequiredOrCookieParam: toPythonRefusalRow(
    'soft-required, or a cookie',
    'soft-required and cookie parameters are not supported',
    ShapeEvidence.unsurveyed,
  ),
  paginatedStream: toPythonRefusalRow(
    'a paginated stream',
    'a paginated stream is not supported',
    ShapeEvidence.unsurveyed,
  ),
  paginatedBody: toPythonRefusalRow(
    'a paginated method with a body that is not JSON',
    'a paginated method with a request body that is not JSON is not supported',
    ShapeEvidence.unsurveyed,
  ),
  paginatedResponse: toPythonRefusalRow(
    'a paginated method with a response that is not JSON',
    'a paginated method with a response that is not JSON is not supported',
    ShapeEvidence.unsurveyed,
  ),
  paginatedVerb: toPythonRefusalRow(
    'a paginated verb no pinned Python SDK shows',
    'pagination on this HTTP method is not supported',
    ShapeEvidence.unseen,
  ),
  pageItem: toPythonRefusalRow(
    'a page item that is neither a declared model nor an inline object',
    'a page item that is neither a model nor an object is not supported',
    ShapeEvidence.unsurveyed,
  ),
  streamingSkipped: toPythonRefusalRow(
    'streaming skipped for Python',
    'its streaming is skipped for this SDK while the method is not',
    ShapeEvidence.notApplicable,
  ),
  streamEvents: toPythonRefusalRow(
    'stream events that are not a declared model',
    'stream events that are not a declared model are not supported',
    ShapeEvidence.unsurveyed,
  ),
  jsonLinesSwitch: toPythonRefusalRow(
    'a JSON Lines stream a param switches on, which no pinned Python SDK shows',
    'a JSON Lines stream switched on by a parameter is not supported',
    ShapeEvidence.unseen,
  ),
  jsonLinesRules: toPythonRefusalRow(
    'a JSON Lines response with no streaming block beside on_event rules that change how its lines are read',
    'a JSON Lines response needs a streaming block when on_event rules change how lines are read',
    ShapeEvidence.unsurveyed,
  ),
  switchlessStream: toPythonRefusalRow(
    'a stream no param switches on, which no pinned Python SDK shows',
    'a stream no parameter switches on is not supported',
    ShapeEvidence.unseen,
  ),
  streamPathParameters: toPythonRefusalRow(
    'a streaming method with path parameters',
    'a streaming method with path parameters is not supported',
    ShapeEvidence.unsurveyed,
  ),
  streamRequiredArgument: toPythonRefusalRow(
    'a streaming method with no required argument',
    'a streaming method with no required argument is not supported',
    ShapeEvidence.unsurveyed,
  ),
  streamSwitchRequired: toPythonRefusalRow(
    'a discriminator that is no optional argument',
    'a streaming switch that is not an optional argument is not supported',
    ShapeEvidence.unsurveyed,
  ),
};
