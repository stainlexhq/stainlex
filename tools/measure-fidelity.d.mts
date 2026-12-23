import type {
  FidelityFileClass,
  FidelityTarget,
  IFidelityReport,
} from './interfaces/fidelity.interface.ts';

/** The file classes, in the order they are reported. */
export const fidelityFileClasses: readonly FidelityFileClass[];

/** Says which class one file of a target's SDK belongs to. */
export function classifyFile(target: FidelityTarget, path: string): FidelityFileClass;

/** Reads every file under a directory as LF-normalised text, keyed by POSIX relative path. */
export function readSdkFiles(root: string): Map<string, string>;

/** Measures a generated SDK against its reference SDK, per file class. */
export function measureFidelity(
  target: FidelityTarget,
  generated: Map<string, string>,
  reference: Map<string, string>,
): IFidelityReport;

/** Renders a measurement as a Markdown table. */
export function formatFidelityTable(report: IFidelityReport): string;
