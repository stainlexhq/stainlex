import type { IParameterModel, IPropertyModel } from '@stainlex/sdk-model';

import type { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';

/**
 * One v1 params struct to write: a method's `<Resource><Method>Params`, or a declared object model's
 * params form, `<Model>Param`.
 */
export interface IGoV1ParamsStruct {
  /** The struct's name, for example `CardNewParams` or `AddressParam`. */
  typeName: string;
  /** Its doc comment's text, or `null`. */
  description: string | null;
  /**
   * The name its inline enums are named under: the struct's own for a method's params, the model's
   * for a params form (`KYBWorkflow` beside `KYBParam`, L:accountholder.go:701,840@008aeaf).
   */
  enumOwnerName: string;
  /** Whether it declares its inline enums; a params form beside a response struct shares that struct's. */
  declaresInlineEnums: boolean;
  /** Its fields: a method's body or query fields, or a model's properties. */
  fields: ReadonlyArray<IParameterModel | IPropertyModel>;
  /**
   * The params forms it embeds after its own fields, as it spells them, for example `BaseParam`: the
   * models its method's body composes (`GoComposedBodyService`, M8 task 735); none for any other struct.
   */
  embeddedTypeNames: readonly string[];
  /**
   * How it is sent: `json`, tagged `json:` with `MarshalJSON`, or `query`, tagged `query:` with
   * `URLQuery` (task 457, O:arrivalanddeparture.go:756-771@f279718).
   */
  encoding: GoParamsEncoding;
  /**
   * The list or map its method sends whole (`findWholeBody`), its one body field, typed as the bare
   * list or map and marshalled as the body (WG:user.go:177-183@21c4647e; M18 tasks 1334 and 1425);
   * `null` for any other struct.
   */
  wholeBody: IParameterModel | null;
  /**
   * Whether its method also takes a raw body (`findRawBody`), so it declares `MarshalMultipart`,
   * which the body option overrides, before its `URLQuery` (CG:zero_trust/dlpdatasetupload.go:311-324@08b721e2;
   * M18 task 1335).
   */
  isBesideRawBody: boolean;
}
