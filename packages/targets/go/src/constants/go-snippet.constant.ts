import {
  DiagnosticSeverity,
  type ISnippetParts,
  type ITargetWarning,
  testValueOmittedCode,
} from '@stainlex/writer-kit';

import type { IGoExampleTestTarget } from '../interfaces/i-go-example-test-target.js';
import type { IGoTestOmission } from '../interfaces/i-go-test-omission.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import { goSnippetExampleName } from './go-readme-example.constant.js';

/** The catalogued Note for a code example left out, the README's own (stainlex-only, F34, F36). */
const exampleOmittedCode = 'Unsupported/ReadmeBlockOmitted';

/**
 * Builds the target a snippet calls, with an example of no slot that only carries the method's
 * `docs.response_property`, which the result's print reads (F36).
 *
 * @param parts - the method and the resources that reach it.
 * @param resource - the written resource that holds the method.
 * @returns the target.
 */
export function toGoSnippetTarget(
  parts: ISnippetParts,
  resource: IGoWrittenResource,
): IGoExampleTestTarget {
  const { method, resourcePath } = parts.located;
  const property = method.docsResponseProperty;
  return {
    resource,
    method,
    example: {
      name: goSnippetExampleName,
      resourcePath,
      methodName: method.name,
      params: {},
      responseProperty: typeof property === 'string' ? property : null,
      assignTo: null,
      fileParam: null,
      filePath: null,
      exampleProperties: null,
    },
  };
}

/**
 * Words the values a Go snippet's call cannot write as `Test/ValueOmitted`, one each, as the
 * generated tests word them (F35, F36).
 *
 * @param parts - the method.
 * @param omissions - the path arguments and required values the call leaves unwritten.
 * @returns the warnings, in the order met.
 */
export function toGoSnippetOmissionWarnings(
  parts: ISnippetParts,
  omissions: readonly IGoTestOmission[],
): ITargetWarning[] {
  const { method, resourcePath } = parts.located;
  const subject = `method ${[...resourcePath, method.name].join('.')}`;
  return omissions.map(({ wireName, reason }) => ({
    code: testValueOmittedCode,
    specPointer: method.specPointer,
    description: `${subject}: the snippet is not written, because ${wireName} is ${reason}`,
  }));
}

/**
 * Words a method the Go README form cannot call, the client's own or one that only streams, as the
 * README's `Unsupported/ReadmeBlockOmitted` Note (F34, F36).
 *
 * @param parts - the method.
 * @returns the one Note.
 */
export function toGoSnippetUncallableNote(parts: ISnippetParts): ITargetWarning {
  const { method, resourcePath } = parts.located;
  return {
    code: exampleOmittedCode,
    severity: DiagnosticSeverity.note,
    specPointer: method.specPointer,
    configKeyPath: null,
    description: `method ${[...resourcePath, method.name].join('.')}: the Go snippet is left out, because the Go README form calls no client-level or stream-only method`,
  };
}
