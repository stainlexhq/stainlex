import type { IGoTestCall } from '../interfaces/i-go-test-call.js';
import type { GoSourceService } from '../services/go-source.service.js';

/**
 * Lays out a struct literal's fields as gofmt does: aligned over each run of fields whose values take one line.
 * A value of several lines, a nested struct, is not aligned, and its lines are indented with the field's.
 *
 * @param rows - the fields, each its key with the colon and its value with the comma.
 * @param indent - what every line starts with.
 * @param goSourceService - aligns a run.
 * @returns the lines.
 */
export const renderFieldRows = (
  rows: ReadonlyArray<readonly string[]>,
  indent: string,
  goSourceService: GoSourceService,
): string[] => {
  const runs: Array<Array<readonly string[]>> = [[]];
  for (const row of rows) {
    if (row.at(-1)?.includes('\n') === true) {
      runs.push([row], []);
    } else {
      runs.at(-1)?.push(row);
    }
  }
  return runs
    .flatMap((run) => goSourceService.alignColumns(run, indent))
    .map((line) => line.replaceAll('\n', `\n${indent}`));
};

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
  ...renderFieldRows(fieldRows, indent, goSourceService),
  ...embeddedStructs.flatMap(({ name, typeName, fieldRows: embeddedRows }) => [
    `${indent}${name}: ${typeName}{`,
    ...renderFieldRows(embeddedRows, `${indent}\t`, goSourceService),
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
