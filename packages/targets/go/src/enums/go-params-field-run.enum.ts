/**
 * The runs a v2 params struct's fields are ordered in (`ParamStructService`), each in
 * `orderSchemaFields` order.
 */
export enum GoParamsFieldRun {
  /**
   * A path field, first in every H and A params struct that has one (H:instancevolume.go:70,
   * 87@8dd4897; A:betaskillversion.go:338, 369@80df704). Ahead of a required `param.Opt` field,
   * which no pin shows beside one, it is UNCONFIRMED.
   */
  path = 'path',
  /** A required `param.Opt` field: a required nullable primitive (A:betamessage.go:606@80df704). */
  requiredOpt = 'requiredOpt',
  /** Any other required field but a constant. */
  requiredOther = 'requiredOther',
  /** An optional `param.Opt` field (H:instance.go:449-458@8dd4897). */
  optionalOpt = 'optionalOpt',
  /** Any other optional field. */
  optionalOther = 'optionalOther',
  /** A constant, last in every A params struct that has one (A:message.go:4120-4126@80df704). */
  constant = 'constant',
  /** A header field, last in every A params struct that has one (A:betafile.go:205-219@80df704). */
  header = 'header',
}

/** The runs in the order a params struct writes them. */
export const goParamsFieldRunOrder: readonly GoParamsFieldRun[] = [
  GoParamsFieldRun.path,
  GoParamsFieldRun.requiredOpt,
  GoParamsFieldRun.requiredOther,
  GoParamsFieldRun.optionalOpt,
  GoParamsFieldRun.optionalOther,
  GoParamsFieldRun.constant,
  GoParamsFieldRun.header,
];
