import {
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  type IPropertyModel,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { TypeScriptDeclarationKind } from '../enums/typescript-declaration-kind.enum.js';
import type { ITypeScriptDeclaration } from '../interfaces/i-typescript-declaration.js';
import type { PageNavigationService } from './page-navigation.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/**
 * The TypeScript type of a field whose purpose fixes it, whatever its fragment says: the counts are
 * numbers, the cursors and URLs strings and `has_next_page` a boolean.
 */
const typeByPurpose: ReadonlyMap<string, string> = new Map([
  ['has_next_page', 'boolean'],
  ['max_per_page', 'number'],
  ['offset_count_param', 'number'],
  ['offset_total_count_field', 'number'],
  ['offset_count_start_field', 'number'],
  ['page_number_param', 'number'],
  ['current_page_number_field', 'number'],
  ['total_page_count_field', 'number'],
  ['next_cursor_param', 'string'],
  ['next_cursor_field', 'string'],
  ['previous_cursor_param', 'string'],
  ['previous_cursor_field', 'string'],
  ['next_cursor_id_param', 'string'],
  ['previous_cursor_id_param', 'string'],
  ['cursor_url_field', 'string'],
]);

/** The header that carries an RFC 8288 `Link` value rather than a bare URL. */
const linkHeaderName = 'link';

/** The helper that reads the next URL out of a `Link` header. */
const readNextLinkName = 'readNextLink';

/**
 * Types and reads the fields of a page class (F13): what each field holds, how the constructor
 * fills it, and the item shape a `cursor_id` page needs.
 *
 * @remarks
 * A field read from a header (`from_header`) is a string or `null`. A `cursor_url` field read from
 * the `Link` header takes the target inside `<...>` of the first link whose `rel` is `next`, links
 * split only outside the brackets, and a value that is not in the `Link` form is taken as the URL
 * itself (UNCONFIRMED, D38, U-28: how Stainless reads `Link` is not documented).
 */
export class PageFieldService {
  /**
   * @param typeScriptNamingService - writes property keys.
   * @param pageNavigationService - writes field accesses.
   */
  constructor(
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly pageNavigationService: PageNavigationService,
  ) {}

  /**
   * Declares the helpers the page classes share: `readNextLink`, when a field reads `Link`.
   *
   * @param schemes - every scheme.
   * @returns the declarations, before the classes.
   */
  buildHelperDeclarations(schemes: readonly IPaginationSchemeModel[]): ITypeScriptDeclaration[] {
    const readsLink = schemes.some(({ responseProperties }) =>
      responseProperties.some((field) => this.isLinkField(field)),
    );
    if (!readsLink) {
      return [];
    }
    return [
      {
        kind: TypeScriptDeclarationKind.constant,
        name: readNextLinkName,
        isExported: false,
        docComment:
          "Reads the next page's URL from a `Link` header: the target, inside `<...>`, of the first link\nwhose space-separated `rel` holds the token `next`, or the whole value when it is not in the\n`Link` form. Links are told apart only outside the brackets, so a comma in a target is part of it.",
        heritage: null,
        members: [],
        initializer: [
          '(value: string | null): string | null => {',
          "if (value === null || !value.trimStart().startsWith('<')) {",
          'return value;',
          '}',
          "for (const [, target = '', params = ''] of value.matchAll(/<([^>]*)>([^<]*)/g)) {",
          'if (params.toLowerCase().split(\';\').slice(1).some((param) => /^rel="?(?:[^"]*\\s)?next(?:[\\s",]|$)/.test(param.trim()))) {',
          'return target;',
          '}',
          '}',
          'return null;',
          '}',
        ].join('\n'),
      },
    ];
  }

  /**
   * Writes the constraint a `cursor_id` page puts on its items: they carry the ID field.
   *
   * @param scheme - the scheme.
   * @returns ` extends { id?: unknown }`, or `''` when no field is read from the items.
   */
  renderItemConstraint(scheme: IPaginationSchemeModel): string {
    const itemField = scheme.responseProperties.find(
      ({ isItemField, paginationPurpose }) => isItemField && paginationPurpose !== null,
    );
    if (itemField === undefined) {
      return '';
    }
    const shape = [...itemField.path]
      .reverse()
      .reduce(
        (inner, wireName) =>
          `{ ${this.typeScriptNamingService.toPropertyKey(wireName)}?: ${inner} }`,
        'unknown',
      );
    return ` extends ${shape}`;
  }

  /**
   * Writes the type a field holds: the items as `Array<Item>`, anything else as its type.
   *
   * @param field - the field.
   * @param isNullable - whether the value may be `null`, as a page field may.
   * @returns the type.
   */
  renderFieldType(field: IPaginationPropertyModel, isNullable: boolean): string {
    if (field.paginationPurpose === 'items') {
      return 'Array<Item>';
    }
    const fixed = typeByPurpose.get(field.paginationPurpose ?? '');
    const base =
      field.fromHeader === null ? (fixed ?? this.renderFragmentType(field.type)) : 'string';
    return isNullable ? `${base} | null` : base;
  }

  /**
   * Tells whether a field is declared required: the items, and a field marked `required`.
   *
   * @param field - the field.
   * @returns `true` when the interface member takes no `?`.
   */
  isDeclaredRequired(field: IPaginationPropertyModel): boolean {
    return field.paginationPurpose === 'items' || field.isRequired;
  }

  /**
   * Tells whether a page class's field may hold `null`: one read from a response header, which may be
   * absent; a body field the scheme does not mark `required`, which the constructor fills with `null`
   * when the body leaves it out; and one whose fragment is nullable. A required, non-nullable body
   * field is written as its type alone, as the reference SDK writes `has_more: boolean` (OM-13
   * amendment).
   *
   * @param field - a top-level field.
   * @returns `true` when its type takes `| null`.
   */
  isFieldNullable(field: IPaginationPropertyModel): boolean {
    return field.fromHeader !== null || !this.isDeclaredRequired(field) || field.type.isNullable;
  }

  /**
   * Writes how the constructor fills a field: from the body, or from a response header.
   *
   * @param field - a top-level field.
   * @returns the expression.
   */
  renderFieldRead(field: IPaginationPropertyModel): string {
    if (field.isTopLevelArray) {
      return 'body || []';
    }
    if (field.fromHeader !== null) {
      const header = `response.headers.get(${JSON.stringify(field.fromHeader)})`;
      return this.isLinkField(field) ? `${readNextLinkName}(${header})` : header;
    }
    const access = this.pageNavigationService.renderAccess('body', field.path);
    if (field.paginationPurpose === 'items') {
      return `${access} || []`;
    }
    return this.isFieldNullable(field) ? `${access} ?? null` : access;
  }

  /** Whether a field is the next URL read from a `Link` header. */
  private isLinkField(field: IPaginationPropertyModel): boolean {
    return (
      field.paginationPurpose === 'cursor_url_field' &&
      field.fromHeader?.toLowerCase() === linkHeaderName
    );
  }

  /** Writes the type a fragment states: a primitive, an array, or an object of its fields. */
  private renderFragmentType(type: TypeReference): string {
    if (type.kind === TypeReferenceKind.array) {
      return 'Array<unknown>';
    }
    if (type.kind === TypeReferenceKind.object) {
      const members = type.properties.map(
        (property: IPropertyModel) =>
          `${this.typeScriptNamingService.toPropertyKey(property.wireName)}?: ${typeByPurpose.get(property.paginationPurpose ?? '') ?? this.renderFragmentType(property.type)} | null;`,
      );
      return `{ ${members.join(' ')} }`;
    }
    if (type.kind !== TypeReferenceKind.primitive || type.primitive === PrimitiveKind.unknown) {
      return 'unknown';
    }
    return type.primitive === PrimitiveKind.integer ? 'number' : type.primitive;
  }
}
