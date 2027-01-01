import {
  ArrayFormat,
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  PrimitiveKind,
  RequestEncoding,
  ResponseKind,
  toAcceptMediaType,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IUnwritableShapeRow, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { extractedFilesVariable } from '../constants/body-bound-names.constant.js';
import { rawEncodings } from '../constants/whole-body.constant.js';
import { toPythonName } from '../constants/python-identifier.constant.js';
import { pythonImports } from '../constants/python-imports.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import { pythonMethodRefusalRows as methodRows } from '../constants/python-method-refusal-rows.constant.js';
import type { IBodyResponseParts } from '../interfaces/i-body-response-parts.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';
import type { IResourceMethodParts } from '../interfaces/i-resource-method-parts.js';
import type { IUploadBodyParts } from '../interfaces/i-upload-body-parts.js';
import type { IUploadBodySource } from '../interfaces/i-upload-body-source.js';

/** The path step that enters every entry of a list (`P resources/images.py:563@5e36cd3`). */
const arraySegment = '<array>';

/**
 * Reads and writes the request bodies that are not JSON, and the responses that are not a model:
 * multipart uploads, raw `content=` bodies, and binary and text responses.
 *
 * @remarks
 * The shapes are the observed ones (F15; `wiki/03-stainless-reference/python-output-observed-v1-2.md`,
 * topic 10). P is openai-python 2.53.0 at `5e36cd3`, the newer vintage the runtime follows:
 * - a multipart method copies the body along the file paths, takes the files out of the copy, then
 *   sends the copy through the params transform with `files=`
 *   (`P resources/files.py:127-136@5e36cd3`, `A resources/beta/files.py:324-338@40155da`); the
 *   `Content-Type: multipart/form-data` it sets only selects the encoding, httpx writes the boundary;
 * - the header is set unconditionally (`P resources/files.py:127-136`, `P resources/images.py:565-570`).
 *   P sets it only `if files:` when every file field is optional (`P resources/skills/skills.py:105-112`,
 *   `P resources/containers/files/files.py:99-105`); stainlex does not, because the conformance
 *   scenario `uploads/f15-nested-object` (`divergences: []`) sends no file and expects a multipart
 *   request, which the guard would turn into JSON. Whether Stainless guards for another reason is
 *   UNCONFIRMED;
 * - a list of files is the path `[name, "<array>"]`, and a field that takes a file or a list is both
 *   paths in the annotation's order (`P resources/images.py:563,565`); the local is `extracted_files`
 *   when a field is named `files` (`P resources/skills/skills.py:105-106`);
 * - a binary response is the concrete response class as `cast_to`, with `Accept` set before the call
 *   (`A resources/beta/files.py:215,232@40155da`, `P resources/audio/speech.py:106@5e36cd3`);
 * - NDJSON sends raw bytes and sets no content type (CF-PY `vectorize/indexes/indexes.py` `insert`
 *   at `f9186cff`, read through R5 section 1 and the F15 carry-over verdicts).
 *
 * Divergence from CF-PY: its `insert` passes `body: FileTypes` through `body=maybe_transform(...)`, so
 * the base client sends it as `json_data` bytes. Stainlex writes a raw body (NDJSON and binary) as
 * `body: FileContent` sent as `content=read_file_content(body)` instead, because the other form would
 * JSON-dump a path or a tuple file. The runtime's `read_file_content` and `content=` carry it
 * (`A _files.py`, `A _base_client.py:598-605`).
 *
 * UNCONFIRMED, as no pinned SDK shows them: a text body (written as `body: str` sent as
 * `content=body.encode()`); the spec's `Content-Type` ahead of the caller's headers on a binary or
 * text body; a text response (`cast_to=str`, which the runtime reads at `_response.py:54`) whose
 * `Accept` the stainlex scenario `uploads/f15-text-response` requires; and a multipart array format
 * other than `brackets`, which no pinned SDK sets.
 *
 * Refused (`Unsupported/NotYetWritten`): a form-urlencoded body, no pinned Python SDK showing one; a
 * JSON Lines body; an NDJSON body that is optional; a multipart body with no file; a file inside an
 * object; a multipart field named `body`; a multipart part sent as JSON (`encoding.<part>.contentType`,
 * which CF-PY sends as one JSON part through `multipart_syntax="json"`, `workers/scripts/scripts.py`
 * `update` at `f9186cff`); and an upload beside a stream.
 */
/**
 * A response with no content: the method returns `None`, passes `cast_to=NoneType` and accepts any
 * media type (`lumaai resources/generations/generations.py:216,228,237@6360134`,
 * `P resources/containers/files/files.py:232,248,259@5e36cd3`).
 */
const noContentResponse: IBodyResponseParts = {
  response: { text: 'None', imports: [] },
  castTo: { text: 'NoneType', imports: [pythonImports.noneType] },
  acceptMediaType: '*/*',
  isBinary: false,
};

export class UploadBodyService {
  /**
   * Reads how a method sends a body that is not JSON.
   *
   * @param source - the method, its parameters and keyword arguments, the multipart array format and
   *   the scope that names the subject on a refusal.
   * @returns the body, or `null` for a JSON body or none.
   * @throws UnwritableSdkModelException for a body the writer does not write yet.
   */
  readBody(source: IUploadBodySource): IUploadBodyParts | null {
    const { method, scope } = source;
    const encoding = method.requestEncoding;
    if (encoding === null || encoding === RequestEncoding.json) {
      return null;
    }
    if (method.streaming !== null) {
      this.refuse(scope, methodRows.uploadBesideStream);
    }
    const mediaType = method.requestMediaType ?? this.refuse(scope, methodRows.bodyMediaType);
    return encoding === RequestEncoding.multipart
      ? this.readMultipartBody(source, mediaType)
      : this.readRawBody(source, encoding, mediaType);
  }

  /** Reads a body sent raw: one positional argument, sent as `content=`. */
  private readRawBody(
    { method, parameters, scope }: IUploadBodySource,
    encoding: RequestEncoding,
    mediaType: string,
  ): IUploadBodyParts {
    if (!rawEncodings.has(encoding)) {
      return this.refuse(
        scope,
        methodRows.bodyEncoding,
        `a ${encoding} request body, which no pinned Python SDK shows`,
      );
    }
    if (encoding === RequestEncoding.ndjson && !method.isRequestBodyRequired) {
      this.refuse(scope, methodRows.optionalNdjsonBody);
    }
    const bodyParameter = parameters.find(
      ({ isPositional, location }) => isPositional && location === ParameterLocation.body,
    );
    if (bodyParameter === undefined) {
      return this.refuse(
        scope,
        methodRows.rawBodyParameter,
        `a ${encoding} request body with no positional body parameter`,
      );
    }
    const annotation =
      encoding === RequestEncoding.text
        ? { text: 'str', imports: [] }
        : { text: 'FileContent', imports: [pythonImports.fileContent] };
    return {
      encoding,
      mediaType,
      positionalArgument: {
        name: bodyParameter.name,
        annotation,
        isRequired: true,
        location: bodyParameter.location,
        description: bodyParameter.description,
      },
      filePaths: [],
      nonDefaultArrayFormat: null,
    };
  }

  /**
   * Reads what a method returns when it is not a JSON model: a binary response, a text one, or one
   * with no content (`noContentResponse`, task 436).
   *
   * @param method - the method.
   * @param isAsync - whether the response is the async twin's.
   * @param scope - names the subject on a refusal.
   * @returns the response, or `null` for any other kind.
   * @throws UnwritableSdkModelException for a binary or text response with no media type.
   */
  readResponse(
    method: IMethodModel,
    isAsync: boolean,
    scope: IPythonTypeScope,
  ): IBodyResponseParts | null {
    if (method.responseKind === ResponseKind.none) {
      return noContentResponse;
    }
    const isBinary = method.responseKind === ResponseKind.binary;
    if (!isBinary && method.responseKind !== ResponseKind.text) {
      return null;
    }
    const acceptMediaType = toAcceptMediaType(
      method.responseMediaType ?? this.refuse(scope, methodRows.responseMediaType),
    );
    if (!isBinary) {
      const text = { text: 'str', imports: [] };
      return { response: text, castTo: text, acceptMediaType, isBinary };
    }
    const response = isAsync
      ? { text: 'AsyncBinaryAPIResponse', imports: [pythonImports.asyncBinaryApiResponse] }
      : { text: 'BinaryAPIResponse', imports: [pythonImports.binaryApiResponse] };
    return { response, castTo: response, acceptMediaType, isBinary };
  }

  /**
   * Writes the statements a method runs after its guards and before its call: the `Accept` of a
   * binary or text response, then the request defaults (the header merges and the resource header
   * among them), then the body's copy, file extraction and `Content-Type`, the order A writes
   * (`A resources/beta/files.py:215-226,312-325@40155da`).
   *
   * @param parts - the method.
   * @param requestDefaults - the request default lines (`ResourceMethodService.renderRequestDefaults`).
   * @returns the lines, indented as a method body.
   */
  renderPrelude(parts: IResourceMethodParts, requestDefaults: readonly string[]): string[] {
    const { upload, bodyResponse } = parts;
    const acceptLines =
      bodyResponse === null
        ? []
        : [
            `        extra_headers = {"Accept": ${JSON.stringify(bodyResponse.acceptMediaType)}, **(extra_headers or {})}`,
          ];
    if (upload === null) {
      return [...acceptLines, ...requestDefaults];
    }
    return [
      ...acceptLines,
      ...requestDefaults,
      ...(upload.encoding === RequestEncoding.multipart
        ? this.renderMultipart(parts, upload)
        : this.renderRawContentType(upload)),
    ];
  }

  /**
   * The call arguments a body adds after `body=`: `files=` for multipart, `content=` for a raw body.
   *
   * @param parts - the method.
   * @returns the arguments, none for a JSON body.
   */
  listCallArguments(parts: IResourceMethodParts): string[] {
    const { upload } = parts;
    if (upload === null) {
      return [];
    }
    if (upload.encoding === RequestEncoding.multipart) {
      return [`files=${this.toFilesVariable(parts)}`];
    }
    const bodyName = upload.positionalArgument?.name ?? 'body';
    if (upload.encoding === RequestEncoding.text) {
      return [`content=${bodyName}.encode()`];
    }
    return [
      parts.isAsync
        ? `content=await async_read_file_content(${bodyName})`
        : `content=read_file_content(${bodyName})`,
    ];
  }

  /**
   * The imports a body adds to the method's module.
   *
   * @param parts - the method.
   * @returns the imports, possibly repeated.
   */
  listImports(parts: IResourceMethodParts): IPythonImport[] {
    const { upload } = parts;
    if (upload === null || upload.encoding === RequestEncoding.text) {
      return [];
    }
    if (upload.encoding === RequestEncoding.multipart) {
      return [
        pythonImports.deepcopyWithPaths,
        pythonImports.extractFiles,
        pythonImports.mapping,
        pythonImports.cast,
      ];
    }
    return [parts.isAsync ? pythonImports.asyncReadFileContent : pythonImports.readFileContent];
  }

  /** The `Content-Type` of a raw body: the spec's media type, ahead of the caller's headers. */
  private renderRawContentType(upload: IUploadBodyParts): string[] {
    if (upload.encoding === RequestEncoding.ndjson) {
      return [];
    }
    return [
      `        extra_headers = {"Content-Type": ${JSON.stringify(upload.mediaType)}, **(extra_headers or {})}`,
    ];
  }

  /**
   * The copy of the body, the extraction of its files and the multipart `Content-Type`. The body is the
   * body fields alone: a keyword path parameter is a keyword argument too, and travels in the path only.
   */
  private renderMultipart(parts: IResourceMethodParts, upload: IUploadBodyParts): string[] {
    const paths = JSON.stringify(upload.filePaths);
    const entries = parts.keywordArguments
      .filter(({ location }) => location === ParameterLocation.body)
      .map(({ name }) => `${JSON.stringify(name)}: ${name}`);
    const filesVariable = this.toFilesVariable(parts);
    const arrayFormat =
      upload.nonDefaultArrayFormat === null
        ? ''
        : `, array_format=${JSON.stringify(upload.nonDefaultArrayFormat)}`;
    const copy =
      entries.length === 1
        ? [`        body = deepcopy_with_paths({${entries[0]}}, ${paths})`]
        : [
            '        body = deepcopy_with_paths(',
            '            {',
            ...entries.map((entry) => `                ${entry},`),
            '            },',
            `            ${paths},`,
            '        )',
          ];
    const contentTypeLines = [
      '        # httpx writes the boundary; this value only selects the multipart encoding.',
      '        extra_headers = {"Content-Type": "multipart/form-data", **(extra_headers or {})}',
    ];
    return [
      ...copy,
      `        ${filesVariable} = extract_files(cast(Mapping[str, object], body), paths=${paths}${arrayFormat})`,
      ...contentTypeLines,
    ];
  }

  /** The local that holds the extracted files: `files`, or `extracted_files` beside a field `files`. */
  private toFilesVariable(parts: IResourceMethodParts): string {
    return parts.keywordArguments.some(({ name }) => name === 'files')
      ? extractedFilesVariable
      : 'files';
  }

  /**
   * The file paths of one multipart field. A file field Python casing renames (`fileData` written
   * `file_data`, `PythonLayoutService.listWrittenParameters`) is refused: `extract_files` names each
   * part by its Python key, before the transform would restore the wire name, and no pinned SDK
   * shows one (task 520-P-init, UNCONFIRMED). A name `x-stainless-param` gives is written as before.
   *
   * @throws UnwritableSdkModelException for such a field.
   */
  private listFieldFilePaths(parameter: IParameterModel, scope: IPythonTypeScope): string[][] {
    const { name, wireName } = parameter;
    const filePaths = this.listFilePaths(parameter.type, [name], scope);
    const isCasedByPython = name !== wireName && name === toPythonName(wireName);
    if (filePaths.length > 0 && isCasedByPython) {
      this.refuse(
        scope,
        methodRows.renamedFileField,
        `a multipart file field ${parameter.wireName} renamed in Python`,
      );
    }
    return filePaths;
  }

  /** Reads a multipart body: the paths of its files. */
  private readMultipartBody(
    { method, parameters, keywordArguments, arrayFormat, scope }: IUploadBodySource,
    mediaType: string,
  ): IUploadBodyParts {
    if (keywordArguments.some(({ name }) => name === 'body')) {
      this.refuse(scope, methodRows.multipartBodyField);
    }
    if (method.jsonEncodedParts.length > 0) {
      this.refuse(
        scope,
        methodRows.multipartJsonPart,
        `a multipart part sent as JSON (encoding.${method.jsonEncodedParts[0] ?? ''}.contentType), which the writer does not write yet`,
      );
    }
    const filePaths = keywordArguments.flatMap(({ name }) => {
      const parameter = parameters.find((candidate) => candidate.name === name);
      return parameter === undefined ? [] : this.listFieldFilePaths(parameter, scope);
    });
    if (filePaths.length === 0) {
      this.refuse(scope, methodRows.multipartWithoutFile);
    }
    return {
      encoding: RequestEncoding.multipart,
      mediaType,
      positionalArgument: null,
      filePaths,
      nonDefaultArrayFormat: arrayFormat === ArrayFormat.brackets ? null : arrayFormat,
    };
  }

  /**
   * Lists where files are in a field, in the order its annotation names them: the field itself for a
   * file, then `<array>` for each list level, each variant of a union in turn.
   *
   * @throws UnwritableSdkModelException for a file inside an object.
   */
  private listFilePaths(
    type: TypeReference,
    prefix: readonly string[],
    scope: IPythonTypeScope,
  ): string[][] {
    if (type.kind === TypeReferenceKind.primitive) {
      return type.primitive === PrimitiveKind.file ? [[...prefix]] : [];
    }
    if (type.kind === TypeReferenceKind.array) {
      return this.listFilePaths(type.items, [...prefix, arraySegment], scope);
    }
    if (type.kind === TypeReferenceKind.union) {
      return type.variants.flatMap(({ type: variant }) =>
        this.listFilePaths(variant, prefix, scope),
      );
    }
    if (type.kind === TypeReferenceKind.object && this.holdsFile(type)) {
      return this.refuse(scope, methodRows.nestedFile);
    }
    return [];
  }

  /** Says whether a type holds a file at any depth. */
  private holdsFile(type: TypeReference): boolean {
    if (type.kind === TypeReferenceKind.primitive) {
      return type.primitive === PrimitiveKind.file;
    }
    if (type.kind === TypeReferenceKind.array) {
      return this.holdsFile(type.items);
    }
    if (type.kind === TypeReferenceKind.union) {
      return type.variants.some(({ type: variant }) => this.holdsFile(variant));
    }
    if (type.kind === TypeReferenceKind.object) {
      return (
        type.properties.some((property) => this.holdsFile(property.type)) ||
        (type.additionalProperties !== null && this.holdsFile(type.additionalProperties))
      );
    }
    return false;
  }

  /**
   * Refuses a shape the writer does not write yet, through its refusal registry row.
   *
   * @param scope - where the shape is written: its subject names the refused shape.
   * @param row - the row.
   * @param reason - the specific reason, when it names more than the row's.
   * @throws UnwritableSdkModelException always.
   */
  private refuse(
    scope: IPythonTypeScope,
    row: IUnwritableShapeRow,
    reason: string = row.reason,
  ): never {
    throw new UnwritableSdkModelException(pythonTarget, scope.subject, reason, row);
  }
}
