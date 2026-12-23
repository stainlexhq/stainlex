import type { IClientModel } from '@stainlex/sdk-model';
import { type IUnwritableShape, type IUnwritableShapeRow, toRowShape } from '@stainlex/writer-kit';

import { goClientRefusalRows } from './go-client-refusal-rows.constant.js';

/** One phase 3 refusal through its registry row, with no spec node. */
const toShape = (
  row: IUnwritableShapeRow,
  description: string,
  configKeyPath: string,
  subject?: string,
): IUnwritableShape =>
  toRowShape(row, {
    description: `${description}, which no pinned Stainless Go SDK shows`,
    specPointer: null,
    configKeyPath,
    subject,
  });

/**
 * Lists the client behaviours the Go writer refuses (M5 task 463), each as `Unsupported/NotYetWritten`
 * owned by phase 3, so an SDK is never built that drops them (P1).
 *
 * @remarks
 * These are the task 463 evidence survey's verdicts. No Stainless Go SDK pinned in the corpus shows
 * them, and openai-go is not Stainless-generated (D103):
 * - **An option default.** A fixes `anthropic-version` in `internal/requestconfig/requestconfig.go:168`
 *   with no option, so a client option with a default is PARTIALLY PINNED at best.
 * - **An option server variable.** NOT PINNED: every `WithEnvironment*` in A, H, K, L and O is a fixed URL.
 * - **`omit_stainless_headers`.** NOT PINNED: every pinned `requestconfig.go` sets the `X-Stainless-*`
 *   headers unconditionally (A and H :163-171).
 *
 * A non-first environment with a `{variable}` stays a Warning (task 451 ruling), and so does an option
 * sent in a header with no default.
 *
 * @param client - the client model.
 * @returns the shapes: each option's default, then its server variable, in option order, then the
 *   omitted Stainless headers.
 */
export const listClientBehaviourRefusals = (client: IClientModel): IUnwritableShape[] => [
  ...client.options.flatMap(({ name, defaultValue, serverVariable }) => [
    ...(defaultValue === null
      ? []
      : [
          toShape(
            goClientRefusalRows.optionDefault,
            `client option ${name}: a default value`,
            `client_settings.opts.${name}.default`,
            name,
          ),
        ]),
    ...(serverVariable === null
      ? []
      : [
          toShape(
            goClientRefusalRows.optionServerVariable,
            `client option ${name}: a server variable`,
            `client_settings.opts.${name}.server_variable`,
            name,
          ),
        ]),
  ]),
  ...(client.isStainlessHeadersOmitted
    ? [
        toShape(
          goClientRefusalRows.omittedStainlessHeaders,
          'omitted Stainless headers',
          'client_settings.omit_stainless_headers',
        ),
      ]
    : []),
];
