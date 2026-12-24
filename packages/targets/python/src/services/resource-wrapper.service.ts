import { pythonImports } from '../constants/python-imports.constant.js';
import {
  rawResponsePropertyDocstring,
  renderWrapperPropertyDocstring,
  streamingResponsePropertyDocstring,
} from '../constants/python-method-docstring.constant.js';
import { wrapperKinds } from '../constants/wrapper-kinds.constant.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IResourceClassNames } from '../interfaces/i-resource-class-names.js';
import type { IResourceWrapperMethod } from '../interfaces/i-resource-wrapper-method.js';
import type { ISubresourceAccessor } from '../interfaces/i-subresource-accessor.js';
import type { IWrapperKind } from '../interfaces/i-wrapper-kind.js';
import type { IWrapperProperty } from '../interfaces/i-wrapper-property.js';

/**
 * Writes a resource's `with_raw_response` and `with_streaming_response` wrappers: the two cached
 * properties of each resource class, and the four wrapper classes that close the module.
 *
 * @remarks
 * The shapes are the observed stock ones, I and O agreeing
 * (`wiki/03-stainless-reference/python-output-observed-v1-2.md`, topic 6):
 * - each resource class has `with_raw_response` and `with_streaming_response`, cached properties that
 *   build the wrapper from the resource (`O resources/agency.py:24-41,78-95@b90fe1f`,
 *   `I resources/embeddings.py:28-45@12b6674`);
 * - each wrapper class keeps the resource as `self._<resource>` and assigns each method through
 *   `to_raw_response_wrapper`, `to_streamed_response_wrapper` or their `async_` forms, from `_response`
 *   (`O resources/agency.py:131-164@b90fe1f`, `I resources/embeddings.py:213-246@12b6674`; A's
 *   `_legacy_response` form is A-only, topic 6). A wrapper's argument list ends with a comma, as
 *   observed, so the formatter keeps one argument per line.
 *
 * A resource with sub-resources reaches each one through a cached property: on the resource classes
 * it builds the sub-resource from the client, before the wrapper properties
 * (`I resources/classifications/classifications.py:20-22,45-47@12b6674`,
 * `A resources/messages/messages.py:79-81@40155da`); on the wrapper classes it wraps the resource's
 * sub-resource, after the method assignments (`I resources/classifications/classifications.py:73-75`,
 * `A resources/messages/messages.py:2975-2984@40155da`).
 *
 * The two wrapper properties carry the fixed docstrings that point at README anchors
 * (`renderWrapperPropertyDocstring`, task 432-M); the sub-resource properties and the wrapper
 * classes' members have none (`I resources/classifications/classifications.py:20-22,73-75@12b6674`).
 */
export class ResourceWrapperService {
  /**
   * Writes the two cached properties of one resource class.
   *
   * @param classNames - the resource's six class names.
   * @param isAsync - whether the properties are the async twin's.
   * @param repository - the repository the docstrings link to: the SDK model's `repositorySlug`.
   * @returns the properties, indented as class members, and their imports.
   */
  renderWrapperProperties(
    classNames: IResourceClassNames,
    isAsync: boolean,
    repository: string | null,
  ): IPythonCodeBlock {
    const properties: readonly IWrapperProperty[] = [
      {
        propertyName: 'with_raw_response',
        wrapperName: isAsync ? classNames.asyncRawResponse : classNames.rawResponse,
        docstring: rawResponsePropertyDocstring,
      },
      {
        propertyName: 'with_streaming_response',
        wrapperName: isAsync ? classNames.asyncStreamingResponse : classNames.streamingResponse,
        docstring: streamingResponsePropertyDocstring,
      },
    ];
    return {
      lines: properties.flatMap(({ propertyName, wrapperName, docstring }, index) => [
        ...(index === 0 ? [] : ['']),
        '    @cached_property',
        `    def ${propertyName}(self) -> ${wrapperName}:`,
        ...renderWrapperPropertyDocstring(docstring, repository),
        `        return ${wrapperName}(self)`,
      ]),
      imports: [pythonImports.cachedProperty],
    };
  }

  /**
   * Writes the cached property of each sub-resource on one resource class, which builds the
   * sub-resource from the client.
   *
   * @param subresources - the resource's written sub-resources, in config order.
   * @param isAsync - whether the properties are the async twin's.
   * @returns the properties, indented as class members, and their imports; no line for none.
   */
  renderSubresourceProperties(
    subresources: readonly ISubresourceAccessor[],
    isAsync: boolean,
  ): IPythonCodeBlock {
    return {
      lines: subresources.flatMap(({ propertyName, classNames }, index) => {
        const className = isAsync ? classNames.async : classNames.sync;
        return [
          ...(index === 0 ? [] : ['']),
          '    @cached_property',
          `    def ${propertyName}(self) -> ${className}:`,
          `        return ${className}(self._client)`,
        ];
      }),
      imports: subresources.flatMap(({ modulePath, classNames }) => [
        pythonImports.cachedProperty,
        {
          module: modulePath,
          name: isAsync ? classNames.async : classNames.sync,
          isPackageModule: true,
        },
      ]),
    };
  }

  /**
   * Writes the four wrapper classes, in the observed order: raw, async raw, streamed, async
   * streamed.
   *
   * @param resourceName - the resource's Python name, which the wrapped resource is kept under.
   * @param classNames - the resource's six class names.
   * @param methods - the methods, in class order, each with whether it returns a binary response.
   * @param subresources - the resource's written sub-resources, in config order.
   * @returns one block per class.
   */
  renderWrapperClasses(
    resourceName: string,
    classNames: IResourceClassNames,
    methods: readonly IResourceWrapperMethod[],
    subresources: readonly ISubresourceAccessor[],
  ): IPythonCodeBlock[] {
    return wrapperKinds.map((kind) => {
      const wrapperName = classNames[kind.classKey];
      const resourceClassName = classNames[kind.resourceKey];
      const imports = methods.flatMap(({ isBinaryResponse }) =>
        this.pickImports(kind, isBinaryResponse),
      );
      const accessors = subresources.map((subresource) =>
        this.renderWrappedSubresource(resourceName, subresource, kind),
      );
      return {
        lines: [
          `class ${wrapperName}:`,
          `    def __init__(self, ${resourceName}: ${resourceClassName}) -> None:`,
          `        self._${resourceName} = ${resourceName}`,
          ...methods.flatMap(({ name, isBinaryResponse }) => [
            '',
            ...this.renderAssignment(resourceName, name, kind, isBinaryResponse),
          ]),
          ...accessors.flatMap(({ lines }) => ['', ...lines]),
        ],
        imports: [...new Set([...imports, ...accessors.flatMap((accessor) => accessor.imports)])],
      };
    });
  }

  /**
   * One sub-resource's cached property on a wrapper class: the sub-resource's wrapper of the same
   * kind around the wrapped resource's sub-resource.
   */
  private renderWrappedSubresource(
    resourceName: string,
    { propertyName, modulePath, classNames }: ISubresourceAccessor,
    kind: IWrapperKind,
  ): IPythonCodeBlock {
    const wrapperName = classNames[kind.classKey];
    return {
      lines: [
        '    @cached_property',
        `    def ${propertyName}(self) -> ${wrapperName}:`,
        `        return ${wrapperName}(self._${resourceName}.${propertyName})`,
      ],
      imports: [
        pythonImports.cachedProperty,
        { module: modulePath, name: wrapperName, isPackageModule: true },
      ],
    };
  }

  /** The imports a method's assignment needs: the plain wrapper, or the custom one and its class. */
  private pickImports(kind: IWrapperKind, isBinaryResponse: boolean): IPythonImport[] {
    return isBinaryResponse ? [kind.customWrapper, kind.binaryClass] : [kind.wrapper];
  }

  /**
   * One method's assignment: the wrapper around the method, a binary response's custom wrapper also
   * naming its concrete response class (`A resources/beta/files.py:646-650,692-696@40155da`).
   */
  private renderAssignment(
    resourceName: string,
    methodName: string,
    kind: IWrapperKind,
    isBinaryResponse: boolean,
  ): string[] {
    const wrapper = isBinaryResponse ? kind.customWrapper : kind.wrapper;
    return [
      `        self.${methodName} = ${wrapper.name}(`,
      `            ${resourceName}.${methodName},`,
      ...(isBinaryResponse ? [`            ${kind.binaryClass.name},`] : []),
      '        )',
    ];
  }
}
