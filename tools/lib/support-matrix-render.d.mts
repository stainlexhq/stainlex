import type {
  ISupportMatrixEntry,
  ISupportMatrixInput,
  ISupportMatrixTarget,
  ISupportMatrixWriter,
} from '../interfaces/support-matrix.interface.ts';

/** Renders the support matrix page from the writers and their refusal registries. */
export function renderSupportMatrix(input: ISupportMatrixInput): string;

/** Reads one registered writer and its refusal registry as a row of the support matrix. */
export function toSupportMatrixTarget(
  writer: ISupportMatrixWriter,
  registry: readonly ISupportMatrixEntry[],
): ISupportMatrixTarget;
