import { ExtensionPlacement } from '../enums/extension-placement.enum.js';
import { ExtensionShape } from '../enums/extension-shape.enum.js';
import type { IExtensionDefinition } from '../interfaces/i-extension-definition.js';

/**
 * F8's extension catalogue: every extension stainlex reads, where it may sit, who acts on it and,
 * where F8 checks it, what shape its value has.
 *
 * @remarks
 * The first 29 rows are F8's table as written (S1, retrieved 2026-10-28), in its order; the 30th,
 * `x-stainless-cli-data-alias`, is F30's (M10 appendix A.23, the reference CLIs'
 * `flagoptions.go:611`), added by M8 task 707 with no shape check because its value's shape is
 * UNCONFIRMED. `x-stainless-naming`
 * is placed on schemas only: the extensions reference documents it on schemas and property schemas,
 * the Anthropic spec uses it on inline variants and array `items`, and no source places it on an
 * operation (erratum 33-R1, ruling R14). `x-enum-descriptions` is
 * not Stainless-prefixed but is catalogued (S11). A row's `shape` is `null` when its owner has a code
 * of its own for a malformed value: `Method/XStainlessInvalidSyntax`, `Model/XStainlessInvalidSyntax`
 * and the three `Terraform/XStainless…Invalid` codes. `x-stainless-examples` is a mapping or a
 * sequence of them, as the catalogue reference documents. `x-stainless-param` is `false` or a name
 * string, as the extensions reference documents ([X]); F8's table says "bool or string", and `true`
 * has no documented meaning, so it is refused with the other wrong kinds. It is also placed on a
 * parameter's own schema, where the reference Anthropic spec writes it 39 times, inside that schema's
 * `x-stainless-override-schema` (erratum 40-R1; raw evidence 09, §11).
 */
export const extensionCatalogue: readonly IExtensionDefinition[] = [
  {
    name: 'x-stainless-method',
    placements: [ExtensionPlacement.operation],
    owner: 'F6',
    shape: null,
  },
  {
    name: 'x-stainless-deprecation-message',
    placements: [ExtensionPlacement.operation, ExtensionPlacement.schema],
    owner: 'F6',
    shape: ExtensionShape.string,
  },
  { name: 'x-stainless-model', placements: [ExtensionPlacement.schema], owner: 'F7', shape: null },
  { name: 'x-stainless-skip', placements: [ExtensionPlacement.schema], owner: 'F7', shape: null },
  {
    name: 'x-stainless-model-skip',
    placements: [ExtensionPlacement.schema],
    owner: 'F7',
    shape: null,
  },
  {
    name: 'x-stainless-model-only',
    placements: [ExtensionPlacement.schema],
    owner: 'F7',
    shape: null,
  },
  {
    name: 'x-stainless-override-schema',
    placements: [ExtensionPlacement.schema],
    owner: 'F8',
    shape: ExtensionShape.object,
  },
  {
    name: 'x-stainless-param',
    placements: [
      ExtensionPlacement.requestBodySchema,
      ExtensionPlacement.parameter,
      ExtensionPlacement.parameterSchema,
    ],
    owner: 'F7',
    shape: ExtensionShape.nameOrFalse,
  },
  {
    name: 'x-stainless-empty-object',
    placements: [ExtensionPlacement.schema, ExtensionPlacement.parameter],
    owner: 'F19',
    shape: ExtensionShape.boolean,
  },
  {
    name: 'x-stainless-any',
    placements: [ExtensionPlacement.schema],
    owner: 'F7',
    shape: ExtensionShape.trueLiteral,
  },
  {
    name: 'x-stainless-naming',
    placements: [ExtensionPlacement.schema],
    owner: 'F7',
    shape: ExtensionShape.object,
  },
  {
    name: 'x-stainless-variantName',
    placements: [ExtensionPlacement.unionVariant],
    owner: 'F7',
    shape: ExtensionShape.string,
  },
  {
    name: 'x-stainless-renameMap',
    placements: [ExtensionPlacement.enumSchema],
    owner: 'F7',
    shape: ExtensionShape.object,
  },
  {
    name: 'x-stainless-const',
    placements: [ExtensionPlacement.singleValueEnum],
    owner: 'F7',
    shape: ExtensionShape.boolean,
  },
  {
    name: 'x-stainless-nominal',
    placements: [ExtensionPlacement.enumSchema],
    owner: 'F23',
    shape: ExtensionShape.boolean,
  },
  {
    name: 'x-stainless-enum-deprecations',
    placements: [ExtensionPlacement.enumSchema],
    owner: 'F7',
    shape: ExtensionShape.array,
  },
  {
    name: 'x-stainless-pagination-property',
    placements: [ExtensionPlacement.paginationProperty],
    owner: 'F13',
    shape: ExtensionShape.object,
  },
  {
    name: 'x-stainless-useDefault',
    placements: [ExtensionPlacement.parameter],
    owner: 'F19',
    shape: ExtensionShape.boolean,
  },
  {
    name: 'x-stainless-soft-required',
    placements: [ExtensionPlacement.parameter],
    owner: 'F6',
    shape: ExtensionShape.boolean,
  },
  {
    name: 'x-stainless-typescript-use-array-suffix',
    placements: [ExtensionPlacement.schema],
    owner: 'F21',
    shape: ExtensionShape.trueLiteral,
  },
  {
    name: 'x-stainless-go-rename-response-model',
    placements: [ExtensionPlacement.schema],
    owner: 'F23',
    shape: ExtensionShape.trueLiteral,
  },
  {
    name: 'x-stainless-only',
    placements: [ExtensionPlacement.mediaType],
    owner: 'F8',
    shape: ExtensionShape.stringArray,
  },
  {
    name: 'x-stainless-snippets',
    placements: [ExtensionPlacement.operation],
    owner: 'F36',
    shape: ExtensionShape.object,
  },
  {
    name: 'x-stainless-examples',
    placements: [ExtensionPlacement.operation],
    owner: 'F45',
    shape: ExtensionShape.objectOrArray,
  },
  {
    name: 'x-stainless-terraform-configurability',
    placements: [ExtensionPlacement.property],
    owner: 'F29',
    shape: null,
  },
  {
    name: 'x-stainless-collection-type',
    placements: [ExtensionPlacement.arrayProperty],
    owner: 'F29',
    shape: null,
  },
  {
    name: 'x-stainless-terraform-always-send',
    placements: [ExtensionPlacement.property],
    owner: 'F29',
    shape: null,
  },
  {
    name: 'x-stainless-auth',
    placements: [ExtensionPlacement.securityScheme],
    owner: 'F11',
    shape: ExtensionShape.object,
  },
  {
    name: 'x-enum-descriptions',
    placements: [ExtensionPlacement.enumSchema],
    owner: 'F7',
    shape: ExtensionShape.stringArray,
  },
  {
    name: 'x-stainless-cli-data-alias',
    placements: [ExtensionPlacement.property],
    owner: 'F30',
    shape: null,
  },
];
