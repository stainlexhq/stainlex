import type { JsonValue } from '@stainlex/config';
import type { IParameterModel } from '@stainlex/sdk-model';

/**
 * The values a call sends, as JSON keyed by the parameter's wire name: a README example's
 * `params`, or the values a snippet derives (F34, F36).
 */
export type MethodCallValues = Readonly<Record<string, JsonValue>>;

/**
 * Values a caller writes itself into a call, as source text keyed by the parameter's wire name, which
 * win over {@link MethodCallValues}: a README section's dual-mode stream `true`, or its
 * `file_uploads` file (F34).
 */
export type MethodCallSuppliedValues = Readonly<Record<string, string>>;

/**
 * Gives a parameter of a call its value as source text, or `null` when the call sends none: read by
 * wire name from a README example, or by location and wire name from a snippet's derived values.
 */
export type MethodCallValueReader = (
  parameter: Pick<IParameterModel, 'location' | 'wireName'>,
) => string | null;
