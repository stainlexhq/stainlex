import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
import { isRequestReadOnly, type ISpecDocument, type SpecPointerService } from '@stainlex/openapi';
import { bodilessHttpMethods } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

/** Every Stainless extension starts with this; the mock has no use for one. */
const stainlessExtensionPrefix = 'x-stainless-';

/** The keywords whose value is an example, copied as written. */
const exampleKeys: readonly string[] = ['example', 'examples'];

/** Where the mock's spec sits in an SDK repository, and where `scripts/mock` looks for it. */
const mockSpecPath = 'scripts/mock-spec.json';

/**
 * Writes `scripts/mock-spec.json`, the copy of the OpenAPI spec the SDK's mock server serves, so CI
 * can run the endpoint tests from a fresh clone without fetching anything (F35, P8).
 *
 * @remarks
 * Written from the spec's bundled document, not from the typed `ISpecDocument.document`: that
 * document is a normalised subset (a 3.1 `type: [T, "null"]` has become `nullable`), and the mock
 * must see the spec as written. Bundled, because the mock gets one file even when the spec is split
 * across several. Prism reads JSON and YAML alike, but one fixed format keeps the output the same
 * whatever the user's spec file was (P3), and JSON is the format Stainless's own bundled spec used.
 */
export class MockSpecFileService {
  /**
   * @param specPointerService - reads and writes the path item a path's `$ref` points at.
   */
  constructor(private readonly specPointerService: SpecPointerService) {}

  /**
   * Builds the bundled spec file.
   *
   * @param spec - the loaded spec, whose bundled document is written.
   * @param unusedBrokenReferences - the references that point at nothing and that nothing generated
   *   reads (D240), as the spec writes them.
   * @returns the file, two-space indented with LF endings and a final newline.
   * @remarks
   * Every `x-stainless-*` key is dropped (F8): they steer the generator, not the mock, and a
   * mock spec should not advertise SDK decisions. `x-enum-descriptions` is not Stainless-prefixed
   * and stays. A property or schema that is itself named `x-stainless-…` is dropped too, a rare
   * clash the mock does not need.
   *
   * Key order is the spec's own, except that JavaScript lists integer-like keys such as response
   * codes first; JSON objects are unordered, so no reader depends on it, and it is the same on
   * every run.
   *
   * A `required` list drops the names of its `readOnly` properties (`dropReadOnlyRequirements`),
   * and a `GET` or `HEAD` operation its `requestBody` (`dropBodilessRequestBodies`). A component
   * schema loses its own top-level `readOnly` (`dropTargetReadOnlyMarkers`).
   *
   * Each `$ref` in `unusedBrokenReferences` is dropped, because Prism does not start on a spec with one
   * broken reference anywhere, also in an endpoint no method uses. A broken reference a method uses
   * stays, so the mock still refuses to start on it.
   */
  build(spec: ISpecDocument, unusedBrokenReferences: readonly string[] = []): IOutputFile {
    const isDropped = (key: string, value: JsonValue): boolean =>
      key.startsWith(stainlessExtensionPrefix) ||
      (key === '$ref' && typeof value === 'string' && unusedBrokenReferences.includes(value));
    const content = JSON.stringify(
      this.dropTargetReadOnlyMarkers(
        this.dropReadOnlyRequirements(this.dropBodilessRequestBodies(spec.bundledDocument), false),
      ),
      (key, value: JsonValue) => (isDropped(key, value) ? undefined : value),
      2,
    );
    return { path: mockSpecPath, content: `${content}\n` };
  }

  /**
   * Copies the spec's document, dropping the `requestBody` of every `GET` and `HEAD` operation
   * (`bodilessHttpMethods`).
   *
   * @param document - the bundled document.
   * @returns the copy; every other key is kept in place.
   * @remarks
   * The SDK never sends such a body (T14, `Method/RequestBodyNotSupported`), and Prism refuses a
   * request without one that the spec marks `required` with 422 "Body parameter is required"
   * (checked against Prism 5, 2026-11-06), so the mock follows the SDK. A path item that is a local
   * `$ref` keeps it, and the path item it points at loses those bodies in its place (D5 review M5).
   * Stainless's equivalent is UNCONFIRMED.
   */
  private dropBodilessRequestBodies(document: JsonValue): JsonValue {
    if (!isJsonObject(document) || !isJsonObject(document.paths)) {
      return document;
    }
    const paths = Object.fromEntries(
      Object.entries(document.paths).map(([path, pathItem]) => [
        path,
        isJsonObject(pathItem) ? this.dropOperationBodies(pathItem) : pathItem,
      ]),
    );
    const referencedPointers = Object.values(document.paths).flatMap((pathItem) =>
      isJsonObject(pathItem) && typeof pathItem.$ref === 'string' && pathItem.$ref.startsWith('#/')
        ? [pathItem.$ref.slice(1)]
        : [],
    );
    return [...new Set(referencedPointers)].reduce<IJsonObject>(
      (copy, pointer) => {
        const target = this.specPointerService.readAt(copy, pointer);
        return isJsonObject(target)
          ? this.specPointerService.writeAt(copy, pointer, this.dropOperationBodies(target))
          : copy;
      },
      { ...document, paths },
    );
  }

  /**
   * Copies a path item with no `requestBody` on its `GET` and `HEAD` operations.
   *
   * @param pathItem - the path item, as the spec writes it.
   * @returns the copy; its other operations and keys are kept as written, in place.
   */
  private dropOperationBodies(pathItem: IJsonObject): IJsonObject {
    const operations = bodilessHttpMethods.flatMap((httpMethod): Array<[string, IJsonObject]> => {
      const operation = pathItem[httpMethod];
      return isJsonObject(operation)
        ? [
            [
              httpMethod,
              Object.fromEntries(
                Object.entries(operation).filter(([key]) => key !== 'requestBody'),
              ),
            ],
          ]
        : [];
    });
    return { ...pathItem, ...Object.fromEntries(operations) };
  }

  /**
   * Copies the document, dropping `readOnly` from the top level of every `components.schemas` entry.
   *
   * @param document - the document, after `dropReadOnlyRequirements`.
   * @returns the copy; every other key is kept in place.
   * @remarks
   * A `readOnly` reached only through a `$ref` target is ignored for requests (`isRequestReadOnly`,
   * ruling 6 of 2026-11-05), but Prism reads it as the referencing property's own, drops the property
   * from the request schema, and `additionalProperties: false` then refuses it with 422. Such a marker
   * sits at the top level of a component schema, so it goes; the markers `isRequestReadOnly` honours
   * (on a property's own node, a `{$ref, readOnly}` sibling or an `allOf` entry beside the `$ref`) sit
   * deeper and stay. `readOnly` does not affect response validation. Stainless's equivalent is
   * UNCONFIRMED.
   */
  private dropTargetReadOnlyMarkers(document: JsonValue): JsonValue {
    if (!isJsonObject(document) || !isJsonObject(document.components)) {
      return document;
    }
    const { components } = document;
    if (!isJsonObject(components.schemas)) {
      return document;
    }
    const schemas = Object.fromEntries(
      Object.entries(components.schemas).map(([name, schema]) => [
        name,
        isJsonObject(schema)
          ? Object.fromEntries(Object.entries(schema).filter(([key]) => key !== 'readOnly'))
          : schema,
      ]),
    );
    return { ...document, components: { ...components, schemas } };
  }

  /**
   * Copies a JSON value, dropping from every `required` list the names its sibling `properties` mark
   * `readOnly` for a request (`isRequestReadOnly`: on the property's own schema or an inline `allOf`
   * entry beside it, never through a `$ref`), the same reading the SDK model's request types use.
   *
   * @param value - the value to copy.
   * @param isPropertyMap - whether `value` is a `properties` map, whose keys are property names, so a
   *   property named `example` is still walked.
   * @remarks
   * OpenAPI 3.0 says a `readOnly` property that is `required` is required in responses only. Prism
   * applies such a requirement to requests as well when it sits inside a composition, so the
   * generated tests, which do not send such a property (T3), would be refused. Dropping the names
   * makes the mock follow the 3.0 reading; response schemas lose the requirement too, which Prism does
   * not need. An `example` or `examples` value is copied as written, never rewritten. A name only a
   * sibling `allOf` entry declares is not looked up. Stainless's equivalent is UNCONFIRMED.
   */
  private dropReadOnlyRequirements(value: JsonValue, isPropertyMap: boolean): JsonValue {
    if (isJsonArray(value)) {
      return value.map((entry) => this.dropReadOnlyRequirements(entry, false));
    }
    if (!isJsonObject(value)) {
      return value;
    }
    const copy = Object.fromEntries(
      Object.entries(value).map(([key, entry]) => {
        const isExample = !isPropertyMap && exampleKeys.includes(key);
        return [
          key,
          isExample ? entry : this.dropReadOnlyRequirements(entry, key === 'properties'),
        ];
      }),
    );
    const { required, properties } = value;
    if (isPropertyMap || !isJsonArray(required) || !isJsonObject(properties)) {
      return copy;
    }
    const kept = required.filter(
      (name) => typeof name !== 'string' || !isRequestReadOnly(properties[name]),
    );
    return { ...copy, required: kept };
  }
}
