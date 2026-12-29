import type { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';

/** What a v2 params struct's field types depend on beyond the field itself. */
export interface IGoParamsScope {
  /** How the struct sends its fields. */
  encoding: GoParamsEncoding;
  /**
   * What an inline enum field's type is named after, `<Owner><Field>`, or `null` when the struct
   * may not hold one: a method's params type names its own (`InstanceNewParamsHypervisor`,
   * H:instance.go:1460, 1571@8dd4897); a params form of a model responses use too reuses the response
   * struct's (`HealthCheckType`, H:instance.go:438, 466@8dd4897).
   */
  inlineEnumOwner: string | null;
  /** Whether the struct declares its inline enums itself, after its methods. */
  isDeclaringInlineEnums: boolean;
  /**
   * Whether the struct is an inline object's (`ParamInlineObjectService`), whose enum fields are a
   * `string` with a field validator in `init()` (H:instance.go:1632, 1644-1648@8dd4897).
   */
  isInlineObject: boolean;
  /**
   * What the name of an inline object's struct ends with: `Param` in a declared model's params form
   * (`ToolInputSchemaParam`, A:message.go@80df704, go-output-observed-v1-6), nothing in a method's params.
   */
  inlineObjectSuffix: string;
}
