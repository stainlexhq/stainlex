/**
 * The name of the npm registry (F39, task 579): the `registry` of the TypeScript package's npm
 * entry, and the `registry` of the publisher that writes its workflow. Declared once, so the model
 * and the publisher cannot disagree.
 */
export const npmRegistry = 'npm';

/**
 * The name of the JSR registry (F39): the `registry` of the TypeScript package's JSR entry, and of the
 * publisher that writes its workflow. Declared once, like `npmRegistry`.
 */
export const jsrRegistry = 'jsr';

/**
 * The name of the PyPI registry (F39, task 580): the `registry` of the Python package's PyPI entry,
 * and of the publisher that writes its workflow. Declared once, like `npmRegistry`.
 */
export const pypiRegistry = 'pypi';

/**
 * The name of the CLI's publisher (F39, M10 task 820): GoReleaser, which builds the program for each system
 * and uploads it to the CLI's own GitHub release. Declared once, like `npmRegistry`.
 */
export const goreleaserRegistry = 'goreleaser';
