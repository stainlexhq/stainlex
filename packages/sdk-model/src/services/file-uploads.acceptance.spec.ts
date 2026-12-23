import type { IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { ArrayFormat } from '../enums/array-format.enum.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { RequestEncoding } from '../enums/request-encoding.enum.js';
import { ResponseKind } from '../enums/response-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import { UnmodelledShapeKind } from '../enums/unmodelled-shape-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/**
 * A spec of uploads, binary and text bodies, and non-JSON responses (F15): every body the request
 * encodings and response kinds read.
 */
const filesSpec = `openapi: 3.1.0
info: { title: Files, version: 1.0.0 }
components:
  schemas:
    Meta: { type: object, properties: { thumb: { type: string, format: binary }, label: { type: string } } }
paths:
  /files:
    post:
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [file]
              properties:
                file: { type: string, format: binary }
                image: { type: string, contentMediaType: image/png }
                attachments: { type: array, items: { type: string, format: binary } }
                purpose: { type: string }
                meta: { $ref: '#/components/schemas/Meta' }
            encoding:
              meta: { contentType: 'application/json; charset=utf-8' }
              purpose: { contentType: text/plain }
      responses: { '200': { description: ok, content: { application/json: { schema: { type: object, properties: { id: { type: string }, meta: { $ref: '#/components/schemas/Meta' } } } } } } }
  /files/raw:
    put:
      requestBody:
        required: true
        content: { application/octet-stream: { schema: { type: string, format: binary } } }
      responses: { '204': { description: ok } }
  /files/optional:
    put:
      requestBody:
        content: { application/pdf: { schema: { type: string, format: binary } } }
      responses: { '204': { description: ok } }
  /files/list:
    post:
      requestBody:
        content: { multipart/form-data: { schema: { type: array, items: { type: string } } } }
      responses: { '204': { description: ok } }
  /files/export:
    get:
      responses: { '200': { description: ok, content: { text/csv: { schema: { type: object, properties: { a: { type: string } } } } } } }
  /files/events:
    get:
      responses: { '200': { description: ok, content: { text/event-stream: { schema: { type: string } } } } }
  /files/choice:
    post:
      requestBody:
        content:
          application/json:
            x-stainless-only: [python]
            schema: { type: object, properties: { name: { type: string } } }
          multipart/form-data:
            schema: { type: object, properties: { name: { type: string } } }
      responses: { '204': { description: ok } }
`;

/** The config binding every operation of the spec to a `files` method. */
const filesConfig = `organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  files:
    methods:
      upload: post /files
      put_raw: put /files/raw
      put_optional: put /files/optional
      upload_list: post /files/list
      export: get /files/export
      events: get /files/events
      choose: post /files/choice
`;

/** The `files` method of this name, or `undefined` when it was left out. */
function findMethod(model: ISdkModel, name: string): IMethodModel | undefined {
  return model.resources[0]?.methods.find((candidate) => candidate.name === name);
}

/** The `files` method of this name, which must have been built. */
function requireMethod(model: ISdkModel, name: string): IMethodModel {
  const method = findMethod(model, name);
  if (method === undefined) {
    throw new Error(`files.${name} was not built`);
  }
  return method;
}

/** The findings of one code. */
function findingsOf(diagnostics: readonly IDiagnostic[], code: string): IDiagnostic[] {
  return diagnostics.filter((diagnostic) => diagnostic.code === code);
}

describe('file uploads, request encodings and response kinds (F15)', () => {
  it('a format: binary property in multipart is PrimitiveKind.file', async () => {
    const { model } = await buildInlineSdkModel(filesSpec, filesConfig);
    const upload = requireMethod(model, 'upload');
    const file = upload.parameters.find(({ name }) => name === 'file');
    const attachments = upload.parameters.find(({ name }) => name === 'attachments');

    expect(upload.requestEncoding).toBe(RequestEncoding.multipart);
    expect(file).toMatchObject({
      location: ParameterLocation.body,
      isRequired: true,
      isPositional: false,
      type: { kind: TypeReferenceKind.primitive, primitive: PrimitiveKind.file },
    });
    expect(attachments?.type).toMatchObject({
      kind: TypeReferenceKind.array,
      items: { kind: TypeReferenceKind.primitive, primitive: PrimitiveKind.file },
    });
    expect(upload.parameters.find(({ name }) => name === 'purpose')?.type).toMatchObject({
      primitive: PrimitiveKind.string,
    });
    expect(upload.responseKind).toBe(ResponseKind.json);
  });

  it('lists the multipart parts whose encoding contentType is JSON, and none for another body', async () => {
    const { model } = await buildInlineSdkModel(filesSpec, filesConfig);

    expect(requireMethod(model, 'upload').jsonEncodedParts).toEqual(['meta']);
    expect(requireMethod(model, 'put_raw').jsonEncodedParts).toEqual([]);
  });

  it('a $ref in a multipart body is expanded there with its file, and its JSON use keeps a string', async () => {
    const { model } = await buildInlineSdkModel(
      filesSpec,
      `${filesConfig}edition: 2026-05-06
`,
    );
    const meta = requireMethod(model, 'upload').parameters.find(({ name }) => name === 'meta');
    const sharedMeta = model.models.find(({ name }) => name === 'Meta');

    expect(meta?.type).toMatchObject({
      kind: TypeReferenceKind.object,
      properties: [
        { wireName: 'label' },
        { wireName: 'thumb', type: { primitive: PrimitiveKind.file } },
      ],
    });
    expect(sharedMeta?.properties.find(({ wireName }) => wireName === 'thumb')?.type).toMatchObject(
      {
        primitive: PrimitiveKind.string,
      },
    );
  });

  it('a 3.1 contentMediaType string is a file', async () => {
    const { model } = await buildInlineSdkModel(filesSpec, filesConfig);
    const image = requireMethod(model, 'upload').parameters.find(({ name }) => name === 'image');

    expect(image?.type).toMatchObject({ primitive: PrimitiveKind.file });
  });

  it('octet-stream gives requestEncoding binary and one required file body parameter', async () => {
    const { model } = await buildInlineSdkModel(filesSpec, filesConfig);
    const putRaw = requireMethod(model, 'put_raw');

    expect(putRaw.requestEncoding).toBe(RequestEncoding.binary);
    expect(putRaw.requestMediaType).toBe('application/octet-stream');
    expect(putRaw.bodyParameterName).toBe('body');
    expect(putRaw.parameters).toMatchObject([
      {
        name: 'body',
        location: ParameterLocation.body,
        isRequired: true,
        isPositional: true,
        type: { kind: TypeReferenceKind.primitive, primitive: PrimitiveKind.file },
      },
    ]);
    expect(putRaw.responseKind).toBe(ResponseKind.none);
    expect(putRaw.unmodelledShapes).toEqual([]);
  });

  it('an optional binary body raises Method/OptionalBinaryRequestBody and is required', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(filesSpec, filesConfig);
    const putOptional = requireMethod(model, 'put_optional');

    expect(putOptional.requestEncoding).toBe(RequestEncoding.binary);
    expect(putOptional.parameters[0]?.isRequired).toBe(true);
    expect(findingsOf(diagnostics, 'Method/OptionalBinaryRequestBody')).toMatchObject([
      {
        severity: 'note',
        location: { spec: { jsonPointer: '/paths/~1files~1optional/put/requestBody' } },
      },
    ]);
  });

  it('a multipart array schema raises Method/InvalidBinaryUpload and drops the method', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(filesSpec, filesConfig);

    expect(findMethod(model, 'upload_list')).toBeUndefined();
    expect(findingsOf(diagnostics, 'Method/InvalidBinaryUpload')).toMatchObject([
      { severity: 'error' },
    ]);
    expect(
      findingsOf(diagnostics, 'Endpoint/NotConfigured').filter(({ message }) =>
        message.includes('/files/list'),
      ),
    ).toEqual([]);
  });

  it('text/csv with an object schema raises Response/SchemaTypeNotValidForText and is text', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(filesSpec, filesConfig);
    const exported = requireMethod(model, 'export');

    expect(exported.responseKind).toBe(ResponseKind.text);
    expect(exported.responseType).toBeNull();
    expect(findingsOf(diagnostics, 'Response/SchemaTypeNotValidForText')).toMatchObject([
      { severity: 'note' },
    ]);
  });

  it('event-stream without streaming is binary', async () => {
    const { model } = await buildInlineSdkModel(filesSpec, filesConfig);

    expect(requireMethod(model, 'events').responseKind).toBe(ResponseKind.binary);
  });

  it('x-stainless-only [python] on json picks multipart for a typescript build', async () => {
    const typescript = await buildInlineSdkModel(filesSpec, filesConfig);
    const python = await buildInlineSdkModel(filesSpec, filesConfig, ['python']);

    expect(requireMethod(typescript.model, 'choose')).toMatchObject({
      requestMediaType: 'multipart/form-data',
      requestEncoding: RequestEncoding.multipart,
    });
    expect(requireMethod(python.model, 'choose')).toMatchObject({
      requestMediaType: 'application/json',
      requestEncoding: RequestEncoding.json,
    });
  });

  it('multipart_settings.array_format repeat is read, unset is brackets, and neither raises Config/NotYetHonoured', async () => {
    const unset = await buildInlineSdkModel(filesSpec, filesConfig);
    const repeat = await buildInlineSdkModel(
      filesSpec,
      `${filesConfig}multipart_settings: { array_format: repeat }\n`,
    );
    const isMultipartFinding = ({ code, message }: IDiagnostic): boolean =>
      code === 'Config/NotYetHonoured' && message.includes('multipart_settings');

    expect(unset.model.multipartSettings).toEqual({ arrayFormat: ArrayFormat.brackets });
    expect(repeat.model.multipartSettings).toEqual({ arrayFormat: ArrayFormat.repeat });
    expect(unset.diagnostics.filter(isMultipartFinding)).toEqual([]);
    expect(repeat.diagnostics.filter(isMultipartFinding)).toEqual([]);
  });
});

/**
 * A spec of the other encodings and kinds (fix round 1): a form body, a multipart response, an event
 * stream, JSON Lines both ways, text both ways, wildcards, invalid uploads and a declared model that
 * holds a file.
 */
const encodingsSpec = `openapi: 3.1.0
info: { title: Encodings, version: 1.0.0 }
components:
  schemas:
    Document: { type: object, properties: { content: { type: string, format: binary }, title: { type: string } } }
paths:
  /forms:
    post:
      requestBody:
        content: { Application/X-WWW-Form-URLEncoded: { schema: { type: object, properties: { name: { type: string } } } } }
      responses: { '204': { description: ok } }
  /mixed:
    get:
      responses: { '200': { description: ok, content: { multipart/mixed: { schema: { type: string } } } } }
  /stream:
    get:
      responses: { '200': { description: ok, content: { 'text/event-stream; charset=utf-8': { schema: { type: string } } } } }
  /lines:
    post:
      requestBody:
        required: true
        content: { application/x-ndjson: { schema: { type: object, properties: { a: { type: string } } } } }
      responses: { '200': { description: ok, content: { application/x-ndjson: { schema: { type: object } } } } }
  /optional-lines:
    post:
      requestBody:
        content: { application/x-ndjson: { schema: { type: object, properties: { a: { type: string } } } } }
      responses: { '204': { description: ok } }
  /jsonl:
    post:
      requestBody:
        content: { application/jsonl: { schema: { type: object, properties: { a: { type: string } } } } }
      responses: { '204': { description: ok } }
  /notes:
    put:
      requestBody:
        required: true
        content: { text/plain: { schema: { type: string } } }
      responses: { '200': { description: ok, content: { 'Text/Plain; charset=utf-8': { schema: { type: string } } } } }
  /anything:
    post:
      requestBody:
        content: { 'application/*': { schema: { type: string, format: binary } } }
      responses: { '200': { description: ok, content: { '*/*': { schema: { type: object } } } } }
  /bare:
    post:
      requestBody: { content: { multipart/form-data: {} } }
      responses: { '204': { description: ok } }
  /nested:
    post:
      requestBody:
        content:
          multipart/form-data:
            schema: { type: object, properties: { meta: { type: object, properties: { size: { type: integer, format: binary } } } } }
      responses: { '204': { description: ok } }
  /documents:
    post:
      requestBody:
        content:
          multipart/form-data:
            schema: { type: object, properties: { doc: { $ref: '#/components/schemas/Document' }, note: { type: string } } }
      responses: { '204': { description: ok } }
`;

/** The config binding every operation of the encodings spec to a `files` method. */
const encodingsConfig = `organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  files:
    models: { document: Document }
    methods:
      submit_form: post /forms
      mixed: get /mixed
      stream: { endpoint: get /stream, streaming: { param_discriminator: null } }
      lines: post /lines
      jsonl: post /jsonl
      optional_lines: post /optional-lines
      notes: put /notes
      anything: post /anything
      bare: post /bare
      nested: post /nested
      documents: post /documents
`;

describe('the other request encodings and response kinds (F15, fix round 1)', () => {
  it('a form-urlencoded body is read like a JSON object body and raises Method/FormUrlEncodedBody', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(requireMethod(model, 'submit_form')).toMatchObject({
      requestEncoding: RequestEncoding.formUrlEncoded,
      parameters: [{ name: 'name', location: ParameterLocation.body, isPositional: false }],
    });
    expect(findingsOf(diagnostics, 'Method/FormUrlEncodedBody')).toMatchObject([
      { severity: 'note', location: { spec: { jsonPointer: '/paths/~1forms/post/requestBody' } } },
    ]);
  });

  it('a multipart/mixed response is binary and raises Response/UnsupportedContentType', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(requireMethod(model, 'mixed').responseKind).toBe(ResponseKind.binary);
    expect(findingsOf(diagnostics, 'Response/UnsupportedContentType')).toMatchObject([
      { severity: 'note' },
    ]);
  });

  it('an event stream with a charset and a streaming block is sse', async () => {
    const { model } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(requireMethod(model, 'stream').responseKind).toBe(ResponseKind.sse);
  });

  it('application/x-ndjson is an ndjson request with one required file body parameter and a jsonl response', async () => {
    const { model } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(requireMethod(model, 'lines')).toMatchObject({
      requestEncoding: RequestEncoding.ndjson,
      bodyParameterName: 'body',
      parameters: [
        {
          name: 'body',
          isRequired: true,
          isPositional: true,
          type: { kind: TypeReferenceKind.primitive, primitive: PrimitiveKind.file },
        },
      ],
      responseKind: ResponseKind.jsonl,
    });
  });

  it('an optional application/x-ndjson body gets no body parameter, as no source shows one', async () => {
    const { model } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(requireMethod(model, 'optional_lines')).toMatchObject({
      requestEncoding: RequestEncoding.ndjson,
      isRequestBodyRequired: false,
      parameters: [],
      bodyParameterName: null,
    });
  });

  it('application/jsonl is a jsonl request with no body parameter', async () => {
    const { model } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(requireMethod(model, 'jsonl')).toMatchObject({
      requestEncoding: RequestEncoding.jsonl,
      parameters: [],
      bodyParameterName: null,
    });
  });

  it('a text/plain body is one string parameter and an upper-case text response is text', async () => {
    const { model } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(requireMethod(model, 'notes')).toMatchObject({
      requestEncoding: RequestEncoding.text,
      responseKind: ResponseKind.text,
      bodyParameterName: 'body',
      parameters: [
        {
          name: 'body',
          isRequired: true,
          isPositional: true,
          type: { kind: TypeReferenceKind.primitive, primitive: PrimitiveKind.string },
        },
      ],
    });
  });

  it('wildcard media types are binary both ways (UNCONFIRMED)', async () => {
    const { model } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(requireMethod(model, 'anything')).toMatchObject({
      requestEncoding: RequestEncoding.binary,
      responseKind: ResponseKind.binary,
    });
  });

  it('a multipart body with no schema raises Method/InvalidBinaryUpload and drops the method', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(findMethod(model, 'bare')).toBeUndefined();
    expect(
      findingsOf(diagnostics, 'Method/InvalidBinaryUpload').filter(({ message }) =>
        message.includes('post /bare'),
      ),
    ).toMatchObject([{ severity: 'error' }]);
  });

  it('a nested format: binary that is not a string raises Method/InvalidBinaryUpload', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(findMethod(model, 'nested')).toBeUndefined();
    expect(
      findingsOf(diagnostics, 'Method/InvalidBinaryUpload').filter(({ message }) =>
        message.includes('/properties/meta/properties/size'),
      ),
    ).toHaveLength(1);
  });

  it('a declared model holding a file in a multipart body is an unmodelled shape, not a string', async () => {
    const { model } = await buildInlineSdkModel(encodingsSpec, encodingsConfig);

    expect(requireMethod(model, 'documents').unmodelledShapes).toEqual([
      {
        kind: UnmodelledShapeKind.fileInDeclaredModel,
        specPointer:
          '/paths/~1documents/post/requestBody/content/multipart~1form-data/schema/properties/doc',
      },
    ]);
  });

  it('a 3.0 contentMediaType string in a multipart body stays a string', async () => {
    const { model } = await buildInlineSdkModel(
      filesSpec.replace('openapi: 3.1.0', 'openapi: 3.0.3'),
      filesConfig,
    );
    const image = requireMethod(model, 'upload').parameters.find(({ name }) => name === 'image');

    expect(image?.type).toMatchObject({ primitive: PrimitiveKind.string });
  });
});

/**
 * A spec of the routes by which a multipart body reaches a declared model holding a file, and of a
 * `$ref` without a file that a multipart body and a JSON response share (M2b task 69).
 */
const routesSpec = `openapi: 3.1.0
info: { title: Routes, version: 1.0.0 }
components:
  schemas:
    Document: { type: object, properties: { content: { type: string, format: binary }, title: { type: string } } }
    Label: { type: object, properties: { text: { type: string } } }
    Tag: { type: object, properties: { name: { type: string } } }
paths:
  /composed:
    post:
      requestBody:
        content:
          multipart/form-data:
            schema: { allOf: [{ $ref: '#/components/schemas/Document' }, { type: object, properties: { note: { type: string } } }] }
      responses: { '204': { description: ok } }
  /copied:
    post:
      requestBody:
        content:
          multipart/form-data:
            schema: { type: object, properties: { doc: { type: object, properties: { content: { type: string, format: binary }, title: { type: string } } } } }
      responses: { '204': { description: ok } }
  /siblings:
    post:
      requestBody:
        content:
          multipart/form-data:
            schema: { type: object, properties: { labelled: { $ref: '#/components/schemas/Label', properties: { doc: { $ref: '#/components/schemas/Document' } } } } }
      responses: { '204': { description: ok } }
  /tagged:
    post:
      requestBody:
        content:
          multipart/form-data:
            schema: { type: object, properties: { file: { type: string, format: binary }, tag: { $ref: '#/components/schemas/Tag' } } }
      responses: { '200': { description: ok, content: { application/json: { schema: { type: object, properties: { tag: { $ref: '#/components/schemas/Tag' } } } } } } }
`;

/** The `/copied` body's `doc` property, an inline copy of `Document`. */
const copiedDocumentPointer =
  '/paths/~1copied/post/requestBody/content/multipart~1form-data/schema/properties/doc';

/** The config binding every operation of the routes spec, with `/copied`'s copy deduplicated. */
const routesConfig = `organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  files:
    models:
      document: { openapi_uri: Document, deduplicate: ['#${copiedDocumentPointer}'] }
    methods:
      composed: post /composed
      copied: post /copied
      siblings: post /siblings
      tagged: post /tagged
edition: 2026-05-06
`;

describe('declared models and shared references in a multipart body (F15, M2b task 69)', () => {
  it('an allOf entry that is a declared model holding a file is an unmodelled shape', async () => {
    const { model } = await buildInlineSdkModel(routesSpec, routesConfig);

    expect(requireMethod(model, 'composed').unmodelledShapes).toEqual([
      {
        kind: UnmodelledShapeKind.fileInDeclaredModel,
        specPointer:
          '/paths/~1composed/post/requestBody/content/multipart~1form-data/schema/allOf/0',
      },
    ]);
  });

  it('an inline copy a deduplicate entry makes a declared model holding a file is an unmodelled shape', async () => {
    const { model } = await buildInlineSdkModel(routesSpec, routesConfig);

    expect(requireMethod(model, 'copied').unmodelledShapes).toEqual([
      { kind: UnmodelledShapeKind.fileInDeclaredModel, specPointer: copiedDocumentPointer },
    ]);
  });

  it('the siblings of a $ref are walked for a declared model holding a file', async () => {
    const { model } = await buildInlineSdkModel(routesSpec, routesConfig);

    expect(requireMethod(model, 'siblings').unmodelledShapes).toEqual([
      {
        kind: UnmodelledShapeKind.fileInDeclaredModel,
        specPointer:
          '/paths/~1siblings/post/requestBody/content/multipart~1form-data/schema/properties/labelled/properties/doc',
      },
    ]);
  });

  it('a $ref holding no file is shared in a multipart body as at its JSON use', async () => {
    const { model } = await buildInlineSdkModel(routesSpec, routesConfig);
    const tag = requireMethod(model, 'tagged').parameters.find(({ name }) => name === 'tag');

    expect(tag?.type).toMatchObject({ kind: TypeReferenceKind.model, name: 'Tag' });
    expect(model.models.filter(({ name }) => name === 'Tag')).toHaveLength(1);
  });
});
