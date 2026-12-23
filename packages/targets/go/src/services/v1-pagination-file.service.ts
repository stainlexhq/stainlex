import { type IOutputFile, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { toOffsetNextPageLines } from '../constants/go-offset-page.constant.js';
import {
  goPaginationFilePath,
  goPaginationPackageName,
} from '../constants/go-pagination.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import {
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral, toGoStructTag } from '../constants/go-string-literal.constant.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoStructFieldDeclaration } from '../interfaces/i-go-struct-field-declaration.js';
import type { IGoV1PageField, IGoV1PageScheme } from '../interfaces/i-go-v1-page-scheme.js';
import type { GoSourceRenderer } from './go-source-renderer.service.js';
import type { GoSourceService } from './go-source.service.js';
import type { V1PaginationSchemeService } from './v1-pagination-scheme.service.js';
import type { V1StructService } from './v1-struct.service.js';

/** The doc comment every `GetNextPage` carries (L:pagination.go:37-39@008aeaf). */
const getNextPageDoc = [
  '// GetNextPage returns the next page as defined by this pagination style. When',
  "// there is no next page, this function will return a 'nil' for the page value, but",
  '// will not return an error',
];

/**
 * Writes the v1 `packages/pagination/pagination.go` (task 464-P): for each written scheme its page
 * type and its auto-pager, as L (lithic-go `008aeaf`) and K (knock-go `4b86a0d`) write them.
 *
 * @remarks
 * - **A struct field holding the cursor** comes first, as a v1 response struct
 *   (K:pagination.go:13-32@4b86a0d).
 * - **Page** (L:pagination.go:14-35@008aeaf; K:pagination.go:34-55@4b86a0d):
 *   - the fields in config order, tagged `json:"x"` and `api:"required"` or `api:"nullable"`;
 *   - `JSON` with its `<page>JSON` metadata struct, then the private `cfg` and `res`;
 *   - `UnmarshalJSON`, then `RawJSON` on the metadata.
 * - **`GetNextPage`** has one of two bodies, then the same request and `SetPageConfig`:
 *   - `cursor_id` (L:41-69): stop on an empty page or a present, false `has_next_page`, then send
 *     the last item's id, read by reflection, as the query parameter;
 *   - a next cursor (K:61-66, 283-288): stop on an empty cursor, else send it as the query parameter;
 *   - an offset (task 1336, UNCONFIRMED on v1): stop on an empty page, else send the request's offset
 *     plus the items received while that is below the total, as GG's v2 `OffsetPage` does
 *     (GG:packages/pagination/pagination.go:142-167@b5bb6af9, `toOffsetNextPageLines`).
 * - **Auto-pager** (L:79-121@008aeaf): `page`, `cur`, `idx`, `run` and `err`, with
 *   `New<Page>AutoPager`, `Next`, `Current`, `Err` and `Index`.
 */
export class V1PaginationFileService {
  /**
   * @param v1PaginationSchemeService - resolves the written schemes.
   * @param v1StructService - names the metadata structs as v1 does.
   * @param goSourceRenderer - lays out the structs as gofmt does.
   * @param goSourceService - imports as gofmt does.
   */
  constructor(
    private readonly v1PaginationSchemeService: V1PaginationSchemeService,
    private readonly v1StructService: V1StructService,
    private readonly goSourceRenderer: GoSourceRenderer,
    private readonly goSourceService: GoSourceService,
  ) {}

  /**
   * Writes the page file.
   *
   * @param context - the SDK, on v1.
   * @returns the file, or `null` when no written method is paginated.
   * @throws UnwritableSdkModelException when a page has no cursor to read (a form the check missed).
   */
  buildFile(context: IGoSdkContext): IOutputFile | null {
    const isPaged = listWrittenResources(context.model.resources).some((resource) =>
      listWrittenMethods(resource.methods).some(({ pagination }) => pagination !== null),
    );
    const pages = this.v1PaginationSchemeService.listPages(context);
    if (!isPaged || pages.length === 0) {
      return null;
    }
    const { modulePath } = context;
    const imports = this.goSourceService.renderImports([
      'net/http',
      ...(pages.some(({ itemCursorFieldName }) => itemCursorFieldName !== null) ? ['reflect'] : []),
      ...(pages.some(({ offset }) => offset !== null) ? ['strconv'] : []),
      `${modulePath}/internal/apijson`,
      `${modulePath}/internal/requestconfig`,
      `${modulePath}/option`,
    ]);
    const body = pages
      .flatMap((page) => [
        ...(page.cursorStruct === null
          ? []
          : [this.renderStruct(page.cursorStruct.typeName, page.cursorStruct.fields, false)]),
        this.renderPage(page),
        this.renderAutoPager(page),
      ])
      .join('\n\n');
    return {
      path: goPaginationFilePath,
      content: `${context.header}package ${goPaginationPackageName}\n\n${imports}${body}\n`,
    };
  }

  /**
   * A struct, its metadata, `UnmarshalJSON` and `RawJSON` (K:pagination.go:13-32@4b86a0d): a page
   * names itself `<Page>[T]` and adds its private `cfg` and `res` (L:pagination.go:14-20@008aeaf).
   *
   * @param typeName - the struct's name.
   * @param fields - its fields, in config order.
   * @param isPage - whether it is a page type rather than a struct a page holds.
   */
  private renderStruct(
    typeName: string,
    fields: readonly IGoV1PageField[],
    isPage: boolean,
  ): string {
    const privateFields = isPage
      ? [
          this.toDeclaration('cfg', '*requestconfig.RequestConfig', null),
          this.toDeclaration('res', '*http.Response', null),
        ]
      : [];
    const name = isPage ? `${typeName}[T]` : typeName;
    const metadataName = this.v1StructService.toMetadataName(typeName);
    return [
      this.goSourceRenderer.renderStruct({
        name: isPage ? `${typeName}[T any]` : typeName,
        description: null,
        fields: [
          ...fields.map((field) =>
            this.toDeclaration(field.fieldName, field.goType, this.toTag(field)),
          ),
          this.toDeclaration('JSON', metadataName, '`json:"-"`'),
          ...privateFields,
        ],
      }),
      this.goSourceRenderer.renderStruct({
        name: metadataName,
        description: `${metadataName} contains the JSON metadata for the struct [${name}]`,
        fields: [
          ...fields.map(({ fieldName }) => this.toDeclaration(fieldName, 'apijson.Field', null)),
          this.toDeclaration('raw', 'string', null),
          this.toDeclaration('ExtraFields', 'map[string]apijson.Field', null),
        ],
      }),
      `func (r *${name}) UnmarshalJSON(data []byte) (err error) {\n\treturn apijson.UnmarshalRoot(data, r)\n}`,
      `func (r ${metadataName}) RawJSON() string {\n\treturn r.raw\n}`,
    ].join('\n\n');
  }

  /** A struct field with no comment. */
  private toDeclaration(name: string, type: string, tag: string | null): IGoStructFieldDeclaration {
    return { name, type, tag, comment: null, description: null, blankLineBefore: false };
  }

  /** A field's tag: `json:"x"`, then `api:"…"` when it is required or nullable. */
  private toTag({ wireName, isRequired, isNullable }: IGoV1PageField): string {
    const flags = [...(isRequired ? ['required'] : []), ...(isNullable ? ['nullable'] : [])];
    const apiTag = flags.length === 0 ? '' : ` api:"${flags.join(',')}"`;
    return toGoStructTag(`json:${toGoStringLiteral(wireName)}${apiTag}`);
  }

  /** A page type with its methods. */
  private renderPage(page: IGoV1PageScheme): string {
    const { typeName } = page;
    return [
      this.renderStruct(typeName, page.fields, true),
      [
        ...getNextPageDoc,
        `func (r *${typeName}[T]) GetNextPage() (res *${typeName}[T], err error) {`,
        ...(page.offset === null
          ? this.renderCursorLines(page)
          : [
              `\tif len(r.${page.itemsFieldName}) == 0 {`,
              '\t\treturn nil, nil',
              '\t}',
              ...toOffsetNextPageLines(page.itemsFieldName, page.offset),
            ]),
        '\tvar raw *http.Response',
        '\tcfg.ResponseInto = &raw',
        '\tcfg.ResponseBodyInto = &res',
        '\terr = cfg.Execute()',
        '\tif err != nil {',
        '\t\treturn nil, err',
        '\t}',
        '\tres.SetPageConfig(cfg, raw)',
        '\treturn res, nil',
        '}',
      ].join('\n'),
      [
        `func (r *${typeName}[T]) SetPageConfig(cfg *requestconfig.RequestConfig, res *http.Response) {`,
        '\tif r == nil {',
        `\t\tr = &${typeName}[T]{}`,
        '\t}',
        '\tr.cfg = cfg',
        '\tr.res = res',
        '}',
      ].join('\n'),
    ].join('\n\n');
  }

  /**
   * The lines that stop or apply the next cursor: the last item's id for `cursor_id`
   * (L:pagination.go:41-60@008aeaf), else the page's cursor (K:pagination.go:61-66@4b86a0d).
   */
  private renderCursorLines(page: IGoV1PageScheme): string[] {
    const param = toGoStringLiteral(page.nextParamName);
    const applyLines = (value: string): string[] => [
      `\terr = cfg.Apply(option.WithQuery(${param}, ${value}))`,
      '\tif err != nil {',
      '\t\treturn nil, err',
      '\t}',
    ];
    if (page.itemCursorFieldName === null || page.hasNextFieldName === null) {
      if (page.nextCursorSelector === null) {
        throw new UnwritableSdkModelException(
          goTarget,
          `pagination scheme ${page.typeName}`,
          'its next cursor',
        );
      }
      return [
        `\tnext := r.${page.nextCursorSelector}`,
        '\tif len(next) == 0 {',
        '\t\treturn nil, nil',
        '\t}',
        '\tcfg := r.cfg.Clone(r.cfg.Context)',
        ...applyLines('next'),
      ];
    }
    const items = page.itemsFieldName;
    const hasNext = page.hasNextFieldName;
    return [
      `\tif len(r.${items}) == 0 {`,
      '\t\treturn nil, nil',
      '\t}',
      '',
      `\tif !r.JSON.${hasNext}.IsMissing() && r.${hasNext} == false {`,
      '\t\treturn nil, nil',
      '\t}',
      `\titems := r.${items}`,
      '\tif items == nil || len(items) == 0 {',
      '\t\treturn nil, nil',
      '\t}',
      '\tcfg := r.cfg.Clone(r.cfg.Context)',
      '\tvalue := reflect.ValueOf(items[len(items)-1])',
      `\tfield := value.FieldByName(${toGoStringLiteral(page.itemCursorFieldName)})`,
      ...applyLines('field.Interface().(string)'),
    ];
  }

  /** A page's auto-pager (L:pagination.go:79-121@008aeaf). */
  private renderAutoPager(page: IGoV1PageScheme): string {
    const { typeName, itemsFieldName: items } = page;
    const pager = `${typeName}AutoPager`;
    return [
      `type ${pager}[T any] struct {`,
      `\tpage *${typeName}[T]`,
      '\tcur  T',
      '\tidx  int',
      '\trun  int',
      '\terr  error',
      '}',
      '',
      `func New${pager}[T any](page *${typeName}[T], err error) *${pager}[T] {`,
      `\treturn &${pager}[T]{`,
      '\t\tpage: page,',
      '\t\terr:  err,',
      '\t}',
      '}',
      '',
      `func (r *${pager}[T]) Next() bool {`,
      `\tif r.page == nil || len(r.page.${items}) == 0 {`,
      '\t\treturn false',
      '\t}',
      `\tif r.idx >= len(r.page.${items}) {`,
      '\t\tr.idx = 0',
      '\t\tr.page, r.err = r.page.GetNextPage()',
      `\t\tif r.err != nil || r.page == nil || len(r.page.${items}) == 0 {`,
      '\t\t\treturn false',
      '\t\t}',
      '\t}',
      `\tr.cur = r.page.${items}[r.idx]`,
      '\tr.run += 1',
      '\tr.idx += 1',
      '\treturn true',
      '}',
      '',
      `func (r *${pager}[T]) Current() T {`,
      '\treturn r.cur',
      '}',
      '',
      `func (r *${pager}[T]) Err() error {`,
      '\treturn r.err',
      '}',
      '',
      `func (r *${pager}[T]) Index() int {`,
      '\treturn r.run',
      '}',
    ].join('\n');
  }
}
