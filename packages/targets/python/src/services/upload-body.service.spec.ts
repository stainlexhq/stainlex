import {
  type IMethodModel,
  type IParameterModel,
  type ISdkModel,
  ParameterLocation,
  RequestEncoding,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IOutputFile, UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import {
  createTestResourceFileService,
  createTestTypesServices,
  scopeUpload,
  withPythonPackage,
} from './python-fixture.spec-support.js';
import { RuffFormatter } from './ruff.formatter.js';

const resourceFileService = createTestResourceFileService();
const { modelFileService, pythonLayoutService } = createTestTypesServices();
const formatter = new RuffFormatter();

/** A resource of a model, its methods reduced to the named ones and patched. */
function locateResource(
  model: ISdkModel,
  resourceName: string,
  methodNames: readonly string[],
  patch: (method: IMethodModel) => IMethodModel,
): IPythonResourceLocation {
  const location = pythonLayoutService
    .listWrittenResources(model)
    .find(({ resource }) => resource.name === resourceName);
  if (location === undefined) {
    throw new Error(`no resource ${resourceName}`);
  }
  const methods = location.resource.methods
    .filter(({ name }) => methodNames.includes(name))
    .map(patch);
  return { ...location, resource: { ...location.resource, methods } };
}

/** Builds one resource module as the writer does. */
function buildResource(model: ISdkModel, location: IPythonResourceLocation): IOutputFile {
  return resourceFileService.buildResourceFile(
    model,
    location,
    modelFileService.mapModelsByName(model),
  );
}

/** Builds and formats the `files` resource, its methods reduced to the named ones. */
async function writeFiles(
  model: ISdkModel,
  methodNames: readonly string[],
  patch: (method: IMethodModel) => IMethodModel = (method) => method,
): Promise<string> {
  const file = buildResource(model, locateResource(model, 'files', methodNames, patch));
  return (await formatter.format(file)).content;
}

/** Says why writing a method of a resource throws. */
function describeRefusal(
  model: ISdkModel,
  resourceName: string,
  methodName: string,
  patch: (method: IMethodModel) => IMethodModel = (method) => method,
): string {
  try {
    buildResource(model, locateResource(model, resourceName, [methodName], patch));
  } catch (error) {
    if (error instanceof UnwritableSdkModelException) {
      return error.reason;
    }
    throw error;
  }
  return 'written';
}

/** Renames a parameter, as `x-stainless-param` would. */
function renameParameter(from: string, to: string): (method: IMethodModel) => IMethodModel {
  return (method) => ({
    ...method,
    parameters: method.parameters.map((parameter): IParameterModel =>
      parameter.name === from ? { ...parameter, name: to } : parameter,
    ),
  });
}

describe('UploadBodyService through the resource writer (M5a task 413)', () => {
  let uploads: ISdkModel;
  let uploadsRepeat: ISdkModel;
  let written: string;

  beforeAll(async () => {
    uploads = withPythonPackage(await buildConformanceFixtureModel('uploads'), 'conformance');
    uploadsRepeat = withPythonPackage(
      await buildConformanceFixtureModel('uploads-repeat'),
      'conformance',
    );
    written = await writeFiles(uploads, ['upload', 'download', 'put_raw', 'put_note', 'summary']);
  });

  it('writes a multipart method: the body copied along its file path, files taken out, the header set unconditionally', () => {
    expect(written).toContain('file: FileTypes | Omit = omit,');
    expect(written).toContain('tags: SequenceNotStr[str] | Omit = omit,');
    expect(written).toContain(
      'files = extract_files(cast(Mapping[str, object], body), paths=[["file"]])',
    );
    expect(written).not.toContain('if files:');
    expect(written).toContain(
      '        extra_headers = {"Content-Type": "multipart/form-data", **(extra_headers or {})}',
    );
    expect(written).toMatch(
      /body=maybe_transform\(body, file_upload_params\.FileUploadParams\),\n\s+files=files,\n\s+options=/,
    );
    expect(written).toContain(
      'body=await async_maybe_transform(body, file_upload_params.FileUploadParams),',
    );
    expect(written).not.toContain('array_format=');
  });

  it('writes a binary response as the concrete class with Accept and its four custom wrappers, and a text response as str', () => {
    expect(written).toContain(
      'extra_headers = {"Accept": "application/pdf", **(extra_headers or {})}',
    );
    expect(written).toContain(') -> BinaryAPIResponse:');
    expect(written).toContain(') -> AsyncBinaryAPIResponse:');
    expect(written).toContain('cast_to=BinaryAPIResponse,');
    expect(written).toContain(
      'self.download = to_custom_raw_response_wrapper(\n            files.download,\n            BinaryAPIResponse,\n        )',
    );
    expect(written).toContain(
      'async_to_custom_streamed_response_wrapper(\n            files.download,\n            AsyncStreamedBinaryAPIResponse,',
    );
    expect(written).toContain('self.upload = to_raw_response_wrapper(');
    expect(written).toContain('extra_headers = {"Accept": "text/plain", **(extra_headers or {})}');
    expect(written).toContain(') -> str:');
    expect(written).toContain('cast_to=str,');
  });

  it('writes a raw binary body as a positional FileContent sent as content=, and a text body as encoded str', () => {
    expect(written).toContain('        file_id: str,\n        body: FileContent,\n        *,');
    expect(written).toContain(
      'extra_headers = {"Content-Type": "application/octet-stream", **(extra_headers or {})}',
    );
    expect(written).toContain('content=read_file_content(body),');
    expect(written).toContain('content=await async_read_file_content(body),');
    expect(written).toContain('        file_id: str,\n        body: str,\n        *,');
    expect(written).toContain(
      'extra_headers = {"Content-Type": "text/plain", **(extra_headers or {})}',
    );
    expect(written).toContain('content=body.encode(),');
    expect(written.split('if not file_id:').length - 1).toBe(8);
  });

  it('passes a multipart array format that is not brackets to extract_files', async () => {
    const repeat = await writeFiles(uploadsRepeat, ['upload']);

    expect(repeat).toContain(
      'files = extract_files(cast(Mapping[str, object], body), paths=[["file"]], array_format="repeat")',
    );
  });

  it('sends an ndjson body with no Content-Type of its own, and refuses an optional one', async () => {
    const ndjson = (method: IMethodModel): IMethodModel => ({
      ...method,
      requestEncoding: RequestEncoding.ndjson,
      requestMediaType: 'application/x-ndjson',
    });
    const required = await writeFiles(uploads, ['put_raw'], ndjson);

    expect(required).toContain('content=read_file_content(body),');
    expect(required).not.toContain('Content-Type');
    expect(
      describeRefusal(uploads, 'files', 'put_raw', (method) => ({
        ...ndjson(method),
        isRequestBodyRequired: false,
      })),
    ).toBe('an optional ndjson request body');
  });

  it('writes a list of files as the path [name, "<array>"], with the repeat format given to extract_files', async () => {
    const asFileList = (method: IMethodModel): IMethodModel => ({
      ...method,
      parameters: method.parameters.map((parameter): IParameterModel =>
        parameter.name === 'file'
          ? {
              ...parameter,
              type: {
                kind: TypeReferenceKind.array,
                items: parameter.type,
                minItems: null,
                maxItems: null,
                isNullable: false,
                namingOverrides: [],
              },
            }
          : parameter,
      ),
    });
    const list = await writeFiles(uploadsRepeat, ['upload'], asFileList);

    expect(list).toContain('file: SequenceNotStr[FileTypes] | Omit = omit,');
    expect(list).toContain(
      'files = extract_files(cast(Mapping[str, object], body), paths=[["file", "<array>"]], array_format="repeat")',
    );
  });

  it('refuses a multipart part sent as JSON', () => {
    expect(
      describeRefusal(uploads, 'files', 'upload', (method) => ({
        ...method,
        jsonEncodedParts: ['meta'],
      })),
    ).toBe(
      'a multipart part sent as JSON (encoding.meta.contentType), which the writer does not write yet',
    );
  });

  it('names the local extracted_files beside a field called files', async () => {
    const renamed = await writeFiles(uploads, ['upload'], renameParameter('file', 'files'));

    expect(renamed).toContain(
      'extracted_files = extract_files(cast(Mapping[str, object], body), paths=[["files"]])',
    );
    expect(renamed).toContain('files=extracted_files,');
  });

  it('refuses a form-urlencoded body, a JSON Lines body and a multipart field named body', () => {
    expect(describeRefusal(uploads, 'forms', 'submit')).toBe(
      'a formUrlEncoded request body, which no pinned Python SDK shows',
    );
    expect(
      describeRefusal(uploads, 'files', 'put_raw', (method) => ({
        ...method,
        requestEncoding: RequestEncoding.jsonl,
      })),
    ).toBe('a jsonl request body, which no pinned Python SDK shows');
    expect(describeRefusal(uploads, 'files', 'upload', renameParameter('purpose', 'body'))).toBe(
      'a multipart field named body',
    );
  });

  it('refuses a multipart file field Python renames, whose part extract_files would name by its Python key (task 520-P-init, UNCONFIRMED)', () => {
    expect(
      describeRefusal(uploads, 'files', 'upload', (method) => ({
        ...method,
        parameters: method.parameters.map((parameter): IParameterModel =>
          parameter.name === 'file'
            ? { ...parameter, name: 'fileData', wireName: 'fileData' }
            : parameter,
        ),
      })),
    ).toBe('a multipart file field fileData renamed in Python');
  });

  it.each([
    [['file'], 'body = deepcopy_with_paths({"file": file}, [["file"]])'],
    [
      ['file', 'purpose'],
      'body = deepcopy_with_paths(\n            {\n                "file": file,\n                "purpose": purpose,\n            },\n            [["file"]],\n        )',
    ],
  ])(
    'puts only the body fields %j in the form, sync and async: a path parameter fills the path and a header its header (F46, T1)',
    async (bodyNames, copy) => {
      const scoped = await writeFiles(uploads, ['upload'], (method) => {
        const wide = scopeUpload(method);
        return {
          ...wide,
          parameters: wide.parameters.filter(
            ({ location, name }) => location !== ParameterLocation.body || bodyNames.includes(name),
          ),
        };
      });

      expect(scoped.split(copy).length - 1).toBe(2);
      expect(scoped).not.toContain('"workspace_id": workspace_id');
      expect(scoped).not.toContain('"x_trace_id": x_trace_id');
      expect(
        scoped.split('path_template("/workspaces/{workspace_id}/files", workspace_id=workspace_id)')
          .length - 1,
      ).toBe(2);
      expect(scoped.split('"X-Trace-Id": x_trace_id').length - 1).toBe(2);
    },
  );

  it('refuses a query parameter beside an upload, so none is sent in the form (F46, T1)', () => {
    expect(
      describeRefusal(uploads, 'files', 'upload', (method) => ({
        ...method,
        parameters: method.parameters.map((parameter): IParameterModel =>
          parameter.name === 'purpose'
            ? { ...parameter, location: ParameterLocation.query }
            : parameter,
        ),
      })),
    ).toBe('query and body parameters together');
  });
});
