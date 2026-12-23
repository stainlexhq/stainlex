import {
  HttpMethod,
  type IMethodModel,
  RequestEncoding,
  ResponseKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { findPageItemClassName } from '../constants/method-responses.constant.js';
import { pythonImports } from '../constants/python-imports.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import { pythonMethodRefusalRows as methodRows } from '../constants/python-method-refusal-rows.constant.js';
import type { IPageItemSource } from '../interfaces/i-page-item-source.js';
import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';
import type { IResourceMethodContext } from '../interfaces/i-resource-method-context.js';
import type { IResourcePageParts } from '../interfaces/i-resource-page-parts.js';
import type { IRefusalCheck } from '../interfaces/i-refusal-check.js';
import type { PythonAnnotationService } from './python-annotation.service.js';
import type { PythonLayoutService } from './python-layout.service.js';
import type { PythonNamingService } from './python-naming.service.js';

/** The HTTP methods a pinned SDK pages: GET (A) and POST (H). */
const pagedHttpMethods: ReadonlySet<HttpMethod> = new Set([HttpMethod.get, HttpMethod.post]);

/**
 * Reads the page a paginated method returns (F13), which the method writes as a call to the
 * resource's `_get_api_list`.
 *
 * @remarks
 * The shapes are the observed ones:
 * - the sync method returns `Sync<Page>[Item]`; the async twin is a plain `def` (no `await`, the sync
 *   `maybe_transform`) returning `AsyncPaginator[Item, Async<Page>[Item]]`
 *   (`A resources/models.py:89-152,220-283@40155da`; `H resources/workspaces/peers/peers.py:154-173,524,537,570-576@9be4f05`);
 * - the page class is named by the scheme as `pagination.py` names it, and imported from it
 *   (`A resources/models.py:16-17@40155da`);
 * - the call passes `page=` after the path, `body=` before `options=`, `model=` with the item, and
 *   `method="post"` last for a POST (`H resources/workspaces/peers/peers.py:154-173@9be4f05`, the
 *   item and the method at `:171-172`).
 *
 * A method whose scheme the writer refuses is still read: the scheme's own refusal, at
 * `pagination[<i>]`, refuses the SDK. Refused (`Unsupported/NotYetWritten`), as no pinned SDK shows
 * them: a paginated method that streams, that sends a body that is not JSON, whose response is not
 * JSON, whose HTTP method is neither GET nor POST, or whose item is neither a declared model nor an
 * inline object written as its own class (`findPageItemClassName`, M7 parity round 1).
 */
export class ResourcePagePartsService {
  /**
   * @param pythonAnnotationService - types a declared model item.
   * @param pythonNamingService - names the page class.
   * @param pythonLayoutService - names an inline item's class module.
   */
  constructor(
    private readonly pythonAnnotationService: PythonAnnotationService,
    private readonly pythonNamingService: PythonNamingService,
    private readonly pythonLayoutService: PythonLayoutService,
  ) {}

  /**
   * Reads one method's page.
   *
   * @param method - the method.
   * @param context - the written models, the casing and whether the method is the async twin's.
   * @param scope - the argument scope, naming the method on a refusal.
   * @returns the page, or `null` for a method that is not paginated.
   * @throws UnwritableSdkModelException for a paginated shape no pinned SDK shows.
   */
  findPageParts(
    method: IMethodModel,
    context: IResourceMethodContext,
    scope: IPythonTypeScope,
  ): IResourcePageParts | null {
    const { pagination } = method;
    if (pagination === null) {
      return null;
    }
    const { itemType } = pagination;
    const refusal = this.findPageRefusal(method, itemType, context);
    if (refusal !== undefined) {
      const { row, reason = row.reason } = refusal;
      throw new UnwritableSdkModelException(pythonTarget, scope.subject, reason, row);
    }
    const item = this.toItem(method, itemType, { context, scope });
    const className = this.pythonNamingService.toTypeName(pagination.schemeName, context.casing);
    const [syncPageClass, asyncPageClass] = [
      this.pythonNamingService.toSyncPageClassName(className),
      this.pythonNamingService.toAsyncPageClassName(className),
    ];
    const pageClass = context.isAsync ? asyncPageClass : syncPageClass;
    const page = {
      text: `${pageClass}[${item.text}]`,
      imports: [
        ...item.imports,
        { module: 'pagination', name: syncPageClass, isPackageModule: true },
        { module: 'pagination', name: asyncPageClass, isPackageModule: true },
      ],
    };
    const returnType = context.isAsync
      ? {
          text: `AsyncPaginator[${item.text}, ${page.text}]`,
          imports: [...page.imports, pythonImports.asyncPaginator],
        }
      : page;
    return { page, item, returnType };
  }

  /**
   * The item's type: an inline item's class, imported from its own module (`findPageItemClassName`),
   * else the declared model.
   */
  private toItem(
    method: IMethodModel,
    itemType: TypeReference,
    { context, scope }: IPageItemSource,
  ): IPythonAnnotation {
    const className = findPageItemClassName(method);
    if (className === null) {
      return this.pythonAnnotationService.toAnnotation(itemType, {
        ...scope,
        side: PythonTypeSide.model,
      });
    }
    const modulePath = this.pythonLayoutService.toMethodResponseModulePath(
      context.typesDirectory,
      className,
      context.casing,
    );
    return {
      text: className,
      imports: [{ module: modulePath.join('.'), name: className, isPackageModule: true }],
    };
  }

  /**
   * Says why a paginated method cannot be written (see the class remarks).
   *
   * @returns the first refused check, with its registry row, or `undefined` when it can.
   */
  private findPageRefusal(
    method: IMethodModel,
    itemType: TypeReference,
    context: IResourceMethodContext,
  ): IRefusalCheck | undefined {
    const { requestEncoding, responseKind, httpMethod } = method;
    const isDeclaredItem =
      itemType.kind === TypeReferenceKind.model &&
      !itemType.isNullable &&
      context.modelsByName.has(itemType.name);
    const refusals: readonly IRefusalCheck[] = [
      { isRefused: method.streaming !== null, row: methodRows.paginatedStream },
      {
        isRefused: requestEncoding !== null && requestEncoding !== RequestEncoding.json,
        row: methodRows.paginatedBody,
        reason: `a paginated method with a ${requestEncoding ?? ''} body`,
      },
      {
        isRefused: responseKind !== ResponseKind.json,
        row: methodRows.paginatedResponse,
        reason: `a paginated method with a ${responseKind} response`,
      },
      {
        isRefused: !pagedHttpMethods.has(httpMethod),
        row: methodRows.paginatedVerb,
        reason: `a paginated ${httpMethod.toUpperCase()}, which no pinned Python SDK shows`,
      },
      {
        isRefused: !isDeclaredItem && findPageItemClassName(method) === null,
        row: methodRows.pageItem,
      },
    ];
    return refusals.find(({ isRefused }) => isRefused);
  }
}
