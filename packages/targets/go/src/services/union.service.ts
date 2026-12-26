import type { IUnionTypeReference } from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { goRootPackageScope, goTarget } from '../constants/go-target.constant.js';
import { toGoStringLiteral, toGoStructTag } from '../constants/go-string-literal.constant.js';
import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoStructField } from '../interfaces/i-go-struct-field.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoUnionField } from '../interfaces/i-go-union-field.js';
import type { IGoUnionVariant } from '../interfaces/i-go-union-variant.js';
import type { GoSourceService } from './go-source.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/**
 * Writes a v2 flattened response union: one struct holding every variant's fields, a marker
 * interface its variants implement, `AsAny` switching on the discriminator, one `As<Variant>` per
 * variant, `RawJSON` and `UnmarshalJSON` (A:message.go:5377-5497@80df704; task 448).
 *
 * @remarks
 * - The doc names the variants, then points at `AsAny` and the `As` methods; a union's own
 *   description is not written, as no A union doc carries one.
 * - A field one variant alone declares says so ("This field is from variant [V]."): 36 of A's 38
 *   flattened unions follow that rule; of the other two, one carries a hand edit
 *   (A:message.go:1458@80df704). The discriminator is a `string` documented `Any of` its values, in
 *   variant order. Fields carry only their `json` tag.
 * - The trailing `JSON` struct has no doc line and no `ExtraFields`, so it aligns with the fields
 *   before it (A:message.go:5414-5431@80df704).
 * - The marker interface has only `impl<Union>()` because the union is used only in responses; a
 *   union with a params form also has `toParamUnion()` (A:message.go:5433-5437@80df704), which is
 *   refused with request unions by task 449 (A:betamessage.go:3953-3959@80df704 is the
 *   response-only form).
 * - `As<Variant>` is named by the variant's discriminator value (`"web_search_result_location"`
 *   gives `AsWebSearchResultLocation` for `CitationsWebSearchResultLocation`,
 *   A:message.go:5466,5489@80df704).
 * - No response union is registered with `apijson.RegisterUnion`: every registration in A is of a
 *   params union.
 */
export class UnionService {
  /**
   * @param responseTypeService - merges the variants' fields and finds the variants.
   * @param goSourceService - aligns and wraps as gofmt does.
   */
  constructor(
    private readonly responseTypeService: ResponseTypeService,
    private readonly goSourceService: GoSourceService,
  ) {}

  /**
   * Writes one flattened response union.
   *
   * @param unionName - its Go type name, ending `Union`.
   * @param type - the union.
   * @param context - the SDK.
   * @returns the declarations.
   * @throws UnwritableSdkModelException when v2 does not write the union (a missed shape).
   */
  renderUnion(unionName: string, type: IUnionTypeReference, context: IGoSdkContext): string {
    const fields = this.responseTypeService.listUnionFields(type, context);
    const variants = this.responseTypeService.listUnionVariantNames(type, context);
    const discriminator = fields?.find(({ isDiscriminator }) => isDiscriminator);
    if (fields === null || variants === null || discriminator === undefined) {
      throw new UnwritableSdkModelException(goTarget, `union ${unionName}`, 'its variants');
    }
    return [
      this.renderStruct(unionName, fields, variants),
      this.renderMarker(unionName, variants),
      this.renderAsAny(unionName, discriminator.goName, variants, context),
      ...variants.map(({ methodName, typeName }) =>
        [
          `func (u ${unionName}) ${methodName}() (v ${typeName}) {`,
          '\tapijson.UnmarshalRoot(json.RawMessage(u.JSON.raw), &v)',
          '\treturn',
          '}',
        ].join('\n'),
      ),
      [
        '// Returns the unmodified JSON received from the API',
        this.goSourceService.renderOneLineFunction({
          signature: `func (u ${unionName}) RawJSON() string`,
          statement: 'return u.JSON.raw',
        }),
      ].join('\n'),
      [
        `func (r *${unionName}) UnmarshalJSON(data []byte) error {`,
        '\treturn apijson.UnmarshalRoot(data, r)',
        '}',
      ].join('\n'),
    ].join('\n\n');
  }

  /**
   * Lists the names a flattened response union declares, for the name-clash check: the union and its
   * marker interface in the root package; its fields, `JSON`, `AsAny`, each `As<Variant>`, `RawJSON`
   * and `UnmarshalJSON` on the union; its `JSON` metadata struct's fields (one per field and `raw`) in
   * a scope of its own; and its marker method on each variant.
   *
   * @param unionName - its Go type name, ending `Union`.
   * @param type - the union.
   * @param context - the SDK model and its naming.
   * @param source - what declares it, for the description.
   * @returns the names; none when v2 does not write the union.
   */
  listUnionNames(
    unionName: string,
    type: IUnionTypeReference,
    context: IGoTypeContext,
    source: string,
  ): IGoDeclaredName[] {
    const fields = this.responseTypeService.listUnionFields(type, context) ?? [];
    const variants = this.responseTypeService.listUnionVariantNames(type, context) ?? [];
    const members = [
      ...fields.map(({ goName }) => goName),
      'JSON',
      'AsAny',
      ...variants.map(({ methodName }) => methodName),
      'RawJSON',
      'UnmarshalJSON',
    ];
    return [
      { scope: goRootPackageScope, name: unionName, source },
      { scope: goRootPackageScope, name: this.toMarkerName(unionName), source },
      ...members.map((name) => ({ scope: `type ${unionName}`, name, source })),
      ...[...fields.map(({ goName }) => goName), 'raw'].map((name) => ({
        scope: `type ${unionName}.JSON`,
        name,
        source,
      })),
      ...variants.map(({ typeName }) => ({
        scope: `type ${typeName}`,
        name: `impl${unionName}`,
        source,
      })),
    ];
  }

  /** The doc and the struct, its fields and its trailing `JSON` struct. */
  private renderStruct(
    unionName: string,
    fields: readonly IGoUnionField[],
    variants: readonly IGoUnionVariant[],
  ): string {
    const variantList = variants.map(({ typeName }) => `[${typeName}]`).join(', ');
    const doc = `${unionName} contains all possible properties and values from ${variantList}.\n\nUse the [${unionName}.AsAny] method to switch on the variant.\n\nUse the methods beginning with 'As' to cast the union to one of its variants.`;
    const values = variants.map(({ discriminatorValue }) => toGoStringLiteral(discriminatorValue));
    const structFields: IGoStructField[] = fields.map((field) => ({
      description: this.toFieldDescription(field, values),
      cells: [
        field.goName,
        field.goType,
        toGoStructTag(`json:${toGoStringLiteral(field.wireName)}`),
      ],
    }));
    return [
      ...this.goSourceService.wrapComment(doc, ''),
      `type ${unionName} struct {`,
      ...this.goSourceService.renderStructFields([
        ...structFields,
        { description: null, cells: ['JSON', 'struct {'] },
      ]),
      ...this.goSourceService.alignColumns(
        [...fields.map(({ goName }) => [goName, 'respjson.Field']), ['raw', 'string']],
        '\t\t',
      ),
      '\t} `json:"-"`',
      '}',
    ].join('\n');
  }

  /** A field's doc: the discriminator's values, or the one variant that declares it. */
  private toFieldDescription(field: IGoUnionField, values: readonly string[]): string | null {
    if (field.isDiscriminator) {
      return `Any of ${values.join(', ')}.`;
    }
    const [onlyVariant, ...others] = field.variantNames;
    return onlyVariant !== undefined && others.length === 0
      ? `This field is from variant [${onlyVariant}].`
      : null;
  }

  /** The marker interface and each variant's marker method, aligned as gofmt aligns one-liners. */
  private renderMarker(unionName: string, variants: readonly IGoUnionVariant[]): string {
    const markerName = this.toMarkerName(unionName);
    return [
      ...this.goSourceService.wrapComment(
        `${markerName} is implemented by each variant of [${unionName}] to add type safety for the return type of [${unionName}.AsAny]`,
        '',
      ),
      `type ${markerName} interface {`,
      `\timpl${unionName}()`,
      '}',
      '',
      ...this.goSourceService.alignColumns(
        variants.map(({ typeName }) => [`func (${typeName}) impl${unionName}()`, '{}']),
        '',
      ),
    ].join('\n');
  }

  /** The marker interface's name: `any`, then the union's name without `Union` (A:message.go:5435@80df704). */
  private toMarkerName(unionName: string): string {
    return `any${unionName.slice(0, -'Union'.length)}`;
  }

  /** `AsAny`, with the switch its doc shows. */
  private renderAsAny(
    unionName: string,
    discriminatorName: string,
    variants: readonly IGoUnionVariant[],
    context: IGoSdkContext,
  ): string {
    return [
      '// Use the following switch statement to find the correct variant',
      '//',
      `//\tswitch variant := ${unionName}.AsAny().(type) {`,
      ...variants.map(({ typeName }) => `//\tcase ${context.packageName}.${typeName}:`),
      '//\tdefault:',
      '//\t  fmt.Errorf("no variant present")',
      '//\t}',
      `func (u ${unionName}) AsAny() ${this.toMarkerName(unionName)} {`,
      `\tswitch u.${discriminatorName} {`,
      ...variants.flatMap(({ discriminatorValue, methodName }) => [
        `\tcase ${toGoStringLiteral(discriminatorValue)}:`,
        `\t\treturn u.${methodName}()`,
      ]),
      '\t}',
      '\treturn nil',
      '}',
    ].join('\n');
  }
}
