import type { IGoTestCall } from '../interfaces/i-go-test-call.js';
import type { GoSourceService } from '../services/go-source.service.js';

/**
 * The lines inside a call's params struct literal: its own fields aligned, then each embedded params
 * form as a literal over several lines, which gofmt aligns with nothing around it (M8 task 735).
 *
 * @param call - the call.
 * @param indent - what each line starts with.
 * @param goSourceService - aligns the fields.
 * @returns the lines, none for a struct with no field set.
 */
export const renderCallFieldLines = (
  { fieldRows, embeddedStructs }: Pick<IGoTestCall, 'fieldRows' | 'embeddedStructs'>,
  indent: string,
  goSourceService: GoSourceService,
): string[] => [
  ...goSourceService.alignColumns(fieldRows, indent),
  ...embeddedStructs.flatMap(({ name, typeName, fieldRows: embeddedRows }) => [
    `${indent}${name}: ${typeName}{`,
    ...goSourceService.alignColumns(embeddedRows, `${indent}\t`),
    `${indent}},`,
  ]),
];

/**
 * A call's params struct as an argument on its own lines.
 *
 * @param call - a call with a params struct.
 * @param indent - what each line starts with.
 * @param goSourceService - aligns the fields.
 * @returns the lines, one for a struct with no field set.
 */
export const renderParamsArgumentLines = (
  call: IGoTestCall,
  indent: string,
  goSourceService: GoSourceService,
): string[] => {
  const fieldLines = renderCallFieldLines(call, `${indent}\t`, goSourceService);
  return fieldLines.length === 0
    ? [`${indent}${call.paramsType ?? ''}{},`]
    : [`${indent}${call.paramsType ?? ''}{`, ...fieldLines, `${indent}},`];
};
