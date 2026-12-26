import type { IGoTestCall } from '../interfaces/i-go-test-call.js';
import type { GoTestCallService } from '../services/go-test-call.service.js';
import { todoContext } from './go-readme-example.constant.js';
import { goStreamingMethodSuffix } from './go-streaming.constant.js';

/**
 * Writes the call of a method's `<Method>Streaming` and the loop over its events (R-J), indented as `main`'s
 * lines.
 *
 * @param call - the method's call, as an awaited method's is written.
 * @param stream - the variable the stream is assigned to.
 * @param goTestCallService - lays out the call.
 * @returns the lines.
 */
export const renderStreamLoopLines = (
  call: IGoTestCall,
  stream: string,
  goTestCallService: GoTestCallService,
): string[] => [
  ...goTestCallService.renderCallLines(
    { ...call, callee: `${call.callee}${goStreamingMethodSuffix}` },
    `${stream} := `,
    todoContext,
    '\t',
  ),
  `\tfor ${stream}.Next() {`,
  `\t\tevent := ${stream}.Current()`,
  '\t\tfmt.Printf("%+v\\n", event)',
  '\t}',
  `\tif err := ${stream}.Err(); err != nil {`,
  '\t\tpanic(err.Error())',
  '\t}',
];
