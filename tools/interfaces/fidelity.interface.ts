/** The three classes of file the fidelity measurement reports on (M18 design 3 §12). */
export type FidelityFileClass = 'generatedApi' | 'runtime' | 'scaffolding';

/** The SDK languages the measurement classifies files for. */
export type FidelityTarget = 'python' | 'go';

/** What one file class measured: files and lines of the generated SDK against the reference SDK. */
export interface IFidelityClassCounts {
  /** Files the reference SDK has in this class. */
  referenceFiles: number;
  /** Files the generated SDK has in this class. */
  generatedFiles: number;
  /** Files at the same path in both. */
  pairedFiles: number;
  /** Paired files whose text is the same (line endings aside). */
  identicalFiles: number;
  /** Lines of every reference file in this class. */
  referenceLines: number;
  /** Lines of every generated file in this class. */
  generatedLines: number;
  /** Lines of paired files that appear in both versions, matched as a multiset per file. */
  identicalLines: number;
}

/** The measurement of one target: one count set per file class. */
export type IFidelityReport = Record<FidelityFileClass, IFidelityClassCounts>;
