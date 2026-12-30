import type { IPythonImport } from '../interfaces/i-python-import.js';

/**
 * Builds a library import.
 *
 * @param module - the library module, such as `typing`.
 * @param name - the imported name.
 * @returns the import.
 */
function toLibraryImport(module: string, name: string): IPythonImport {
  return { module, name, isPackageModule: false };
}

/**
 * Builds an import of a whole library module, `import <module>`: an empty `module`, the module as
 * the `name` (`IPythonImport`).
 *
 * @param module - the library module, such as `datetime`.
 * @returns the import.
 */
function toWholeModuleImport(module: string): IPythonImport {
  return { module: '', name: module, isPackageModule: false };
}

/**
 * Builds an import from the SDK package's runtime.
 *
 * @param module - the runtime module, such as `_models`.
 * @param name - the imported name.
 * @returns the import.
 */
function toRuntimeImport(module: string, name: string): IPythonImport {
  return { module, name, isPackageModule: true };
}

/**
 * Every library and runtime name the generated `types/` and `resources/` modules import, each
 * declared once. The `types/` modules' are the observed ones
 * (`wiki/03-stainless-reference/python-output-observed-v1.md`, topic 5): `typing` for `List`,
 * `Dict`, `Iterable`, `Union` and `Optional`
 * (`O types/vehicles_for_agency_list_response.py:3@b90fe1f`); `typing_extensions` for `Literal`,
 * `Required`, `Annotated`, `TypeAlias` and `TypedDict`
 * (`A types/completion_create_params.py:6@40155da`); pydantic's `Field` as `FieldInfo`
 * (`O types/agency_retrieve_response.py:5@b90fe1f`); `datetime` from `datetime`
 * (`A types/model_info.py:4@40155da`); `date` from `datetime` in a resource module
 * (`O resources/schedule_for_stop.py:6@b90fe1f`) and the `datetime` module whole in a params module
 * (`O types/schedule_for_stop_retrieve_params.py:5@b90fe1f`); and the runtime's `BaseModel`, `PropertyInfo` and
 * `SequenceNotStr` (`A types/completion_create_params.py:8-9@40155da`). `pagination.py` adds `Generic`,
 * `TypeVar`, `Any`, `cast`, `override`, `Protocol` and `runtime_checkable`, and the base client's page
 * names (`A pagination.py:3-6@40155da`, `L pagination.py:3-6@a345491`).
 *
 * The resource modules' names follow (`O resources/arrival_and_departure.py:11-21@b90fe1f`): the
 * request types and sentinels of `_types`, the transforms and `path_template` of `_utils`,
 * `cached_property` of `_compat`, the resource bases, the four wrappers of `_response`,
 * `make_request_options`, and, for a method a param switches to streaming, `overload`,
 * `required_args` and the stream classes (`A resources/completions.py:5-18@40155da`). An upload adds
 * `deepcopy_with_paths`, `extract_files`, `Mapping`, `cast` and `FileTypes`
 * (`P resources/files.py:7,14-16@5e36cd3`; P is openai-python 2.53.0, the newer vintage),
 * a binary response the concrete response classes and the custom wrappers
 * (`A resources/beta/files.py:23-34@40155da`). A method timeout adds `is_given` and `DEFAULT_TIMEOUT`
 * (`A resources/completions.py:13,17@40155da`). A JSON Lines method adds the two decoders of
 * `_decoders.jsonl` (`A resources/messages/batches.py:19@40155da`, task 437). An object with properties
 * and a map adds the runtime's `set_pydantic_config` (`A types/tool_param.py:9@40155da`, task 480).
 */
export const pythonImports = {
  list: toLibraryImport('typing', 'List'),
  dict: toLibraryImport('typing', 'Dict'),
  iterable: toLibraryImport('typing', 'Iterable'),
  union: toLibraryImport('typing', 'Union'),
  optional: toLibraryImport('typing', 'Optional'),
  literal: toLibraryImport('typing_extensions', 'Literal'),
  required: toLibraryImport('typing_extensions', 'Required'),
  annotated: toLibraryImport('typing_extensions', 'Annotated'),
  typeAlias: toLibraryImport('typing_extensions', 'TypeAlias'),
  typedDict: toLibraryImport('typing_extensions', 'TypedDict'),
  fieldInfo: toLibraryImport('pydantic', 'Field as FieldInfo'),
  datetime: toLibraryImport('datetime', 'datetime'),
  date: toLibraryImport('datetime', 'date'),
  datetimeModule: toWholeModuleImport('datetime'),
  aliasedDatetimeModule: toWholeModuleImport('datetime as _datetime'),
  baseModel: toRuntimeImport('_models', 'BaseModel'),
  genericModel: toRuntimeImport('_models', 'GenericModel'),
  setPydanticConfig: toRuntimeImport('_models', 'set_pydantic_config'),
  propertyInfo: toRuntimeImport('_utils', 'PropertyInfo'),
  sequenceNotStr: toRuntimeImport('_types', 'SequenceNotStr'),
  fileTypes: toRuntimeImport('_types', 'FileTypes'),
  fileContent: toRuntimeImport('_types', 'FileContent'),
  mapping: toLibraryImport('typing', 'Mapping'),
  deepcopyWithPaths: toRuntimeImport('_files', 'deepcopy_with_paths'),
  readFileContent: toRuntimeImport('_files', 'read_file_content'),
  asyncReadFileContent: toRuntimeImport('_files', 'async_read_file_content'),
  extractFiles: toRuntimeImport('_utils', 'extract_files'),
  any: toLibraryImport('typing', 'Any'),
  cast: toLibraryImport('typing', 'cast'),
  generic: toLibraryImport('typing', 'Generic'),
  typeVar: toLibraryImport('typing', 'TypeVar'),
  type: toLibraryImport('typing', 'Type'),
  httpxModule: toWholeModuleImport('httpx'),
  httpxResponse: toLibraryImport('httpx', 'Response'),
  isMapping: toRuntimeImport('_utils', 'is_mapping'),
  maybeCoerceInteger: toRuntimeImport('_utils', 'maybe_coerce_integer'),
  maybeCoerceBoolean: toRuntimeImport('_utils', 'maybe_coerce_boolean'),
  override: toLibraryImport('typing_extensions', 'override'),
  protocol: toLibraryImport('typing_extensions', 'Protocol'),
  runtimeCheckable: toLibraryImport('typing_extensions', 'runtime_checkable'),
  basePage: toRuntimeImport('_base_client', 'BasePage'),
  baseSyncPage: toRuntimeImport('_base_client', 'BaseSyncPage'),
  baseAsyncPage: toRuntimeImport('_base_client', 'BaseAsyncPage'),
  pageInfo: toRuntimeImport('_base_client', 'PageInfo'),
  asyncPaginator: toRuntimeImport('_base_client', 'AsyncPaginator'),
  overload: toLibraryImport('typing_extensions', 'overload'),
  body: toRuntimeImport('_types', 'Body'),
  query: toRuntimeImport('_types', 'Query'),
  headers: toRuntimeImport('_types', 'Headers'),
  notGivenType: toRuntimeImport('_types', 'NotGiven'),
  notGiven: toRuntimeImport('_types', 'not_given'),
  omitType: toRuntimeImport('_types', 'Omit'),
  omit: toRuntimeImport('_types', 'omit'),
  noneType: toRuntimeImport('_types', 'NoneType'),
  pathTemplate: toRuntimeImport('_utils', 'path_template'),
  requiredArgs: toRuntimeImport('_utils', 'required_args'),
  maybeTransform: toRuntimeImport('_utils', 'maybe_transform'),
  asyncMaybeTransform: toRuntimeImport('_utils', 'async_maybe_transform'),
  cachedProperty: toRuntimeImport('_compat', 'cached_property'),
  syncApiResource: toRuntimeImport('_resource', 'SyncAPIResource'),
  asyncApiResource: toRuntimeImport('_resource', 'AsyncAPIResource'),
  toRawResponseWrapper: toRuntimeImport('_response', 'to_raw_response_wrapper'),
  toStreamedResponseWrapper: toRuntimeImport('_response', 'to_streamed_response_wrapper'),
  asyncToRawResponseWrapper: toRuntimeImport('_response', 'async_to_raw_response_wrapper'),
  asyncToStreamedResponseWrapper: toRuntimeImport(
    '_response',
    'async_to_streamed_response_wrapper',
  ),
  binaryApiResponse: toRuntimeImport('_response', 'BinaryAPIResponse'),
  asyncBinaryApiResponse: toRuntimeImport('_response', 'AsyncBinaryAPIResponse'),
  streamedBinaryApiResponse: toRuntimeImport('_response', 'StreamedBinaryAPIResponse'),
  asyncStreamedBinaryApiResponse: toRuntimeImport('_response', 'AsyncStreamedBinaryAPIResponse'),
  toCustomRawResponseWrapper: toRuntimeImport('_response', 'to_custom_raw_response_wrapper'),
  asyncToCustomRawResponseWrapper: toRuntimeImport(
    '_response',
    'async_to_custom_raw_response_wrapper',
  ),
  toCustomStreamedResponseWrapper: toRuntimeImport(
    '_response',
    'to_custom_streamed_response_wrapper',
  ),
  asyncToCustomStreamedResponseWrapper: toRuntimeImport(
    '_response',
    'async_to_custom_streamed_response_wrapper',
  ),
  makeRequestOptions: toRuntimeImport('_base_client', 'make_request_options'),
  isGiven: toRuntimeImport('_utils', 'is_given'),
  stripNotGiven: toRuntimeImport('_utils', 'strip_not_given'),
  defaultTimeout: toRuntimeImport('_constants', 'DEFAULT_TIMEOUT'),
  stream: toRuntimeImport('_streaming', 'Stream'),
  asyncStream: toRuntimeImport('_streaming', 'AsyncStream'),
  jsonlDecoder: toRuntimeImport('_decoders.jsonl', 'JSONLDecoder'),
  asyncJsonlDecoder: toRuntimeImport('_decoders.jsonl', 'AsyncJSONLDecoder'),
} as const satisfies Readonly<Record<string, IPythonImport>>;
