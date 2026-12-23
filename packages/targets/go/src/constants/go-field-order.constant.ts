import { type IParameterModel, type IPropertyModel, ParameterLocation } from '@stainlex/sdk-model';

import type { IGoParamsField } from '../interfaces/i-go-params-field.js';

/** The wire names a Go struct writes first in their group, in this order (UNCONFIRMED beyond the two). */
const leadingWireNames: readonly string[] = ['id', 'token'];

/**
 * Orders a Go struct's fields, on both surfaces: the required ones, then the optional ones; in each
 * group `id` and `token` lead, then the rest in wire-name order.
 *
 * @remarks
 * - The lead is observed: `token` comes first among `Account`'s required fields although `created`
 *   sorts before it (L:account.go:129-137@008aeaf, and its metadata at :196-200), and `id` comes
 *   before `agencyId` (O:route.go:95-97@f279718). With those two set aside, every response struct's
 *   groups in L and O are in wire-name order (task 454 review, I1). A params group leads with
 *   `token` too (L:hold.go:305-307@008aeaf).
 * - v2 leads with `id` as well: `Build` declares `ID` before `CreatedAt` (H:build.go:112-116@8dd4897),
 *   and every v2 struct with an `id` field declares it first among its group (6 of 6 in H, 18 of 18
 *   in A; task 454 review, I1). A v2 params struct applies it within each kind of its optional
 *   group, `param.Opt` fields first (`ParamStructService.orderParamsFields`, H:instance.go:449-462@8dd4897).
 * - A required v2 constant field (`Role constant.Assistant`) is ordered among the required fields,
 *   in wire-name order (A:message.go:3341-3433@80df704).
 * - UNCONFIRMED: whether that is a rule of these two names or the specs' own order on schemas that
 *   happen to be alphabetised; and which of `id` and `token` leads when a struct has both.
 *
 * @param fields - a model's properties or a method's body fields.
 * @returns them in the order the struct declares them.
 */
export const orderGoFields = <T extends IPropertyModel | IParameterModel | IGoParamsField>(
  fields: readonly T[],
): T[] => {
  const rank = ({ wireName }: T): number => {
    const index = leadingWireNames.indexOf(wireName);
    return index < 0 ? leadingWireNames.length : index;
  };
  const byLeadThenWireName = (first: T, second: T): number => {
    const rankDifference = rank(first) - rank(second);
    if (rankDifference !== 0) {
      return rankDifference;
    }
    return first.wireName < second.wireName ? -1 : 1;
  };
  return [
    ...fields.filter(({ isRequired }) => isRequired).sort(byLeadThenWireName),
    ...fields.filter(({ isRequired }) => !isRequired).sort(byLeadThenWireName),
  ];
};

/**
 * Whether a params field is a header field, which a v1 params struct declares last and tags
 * `header:` (L:card.go:1324@008aeaf; M18 task 1331).
 *
 * @param field - a method's parameter or a model's property.
 * @returns whether it is a header parameter.
 */
export const isHeaderField = (field: IParameterModel | IPropertyModel): boolean =>
  'location' in field && field.location === ParameterLocation.header;

/**
 * Whether a params field, on either surface, is a query parameter, tagged `query:` whatever its
 * struct's encoding, beside a JSON body too (M18 task 1420).
 *
 * @param field - a params field.
 * @returns whether it is a query parameter.
 */
export const isQueryField = (field: IParameterModel | IPropertyModel | IGoParamsField): boolean =>
  'location' in field && field.location === ParameterLocation.query;

/**
 * Orders a v1 params struct's fields: its body or query fields by `orderGoFields`, then its header
 * fields, as L declares `IdempotencyKey` after every body field (L:card.go:1303-1324@008aeaf).
 *
 * @param fields - a method's params fields or a model's properties.
 * @returns them in the order the struct declares them.
 */
export const orderV1ParamsFields = (
  fields: ReadonlyArray<IParameterModel | IPropertyModel>,
): Array<IParameterModel | IPropertyModel> => [
  ...orderGoFields(fields.filter((field) => !isHeaderField(field))),
  ...orderGoFields(fields.filter(isHeaderField)),
];
