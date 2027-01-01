/** The committed template: the release workflow of an SDK whose target needs no toolchain. */
export const releaseWorkflowTemplate: string;

/** Python's and Go's setup steps, for the workflows that build every language. */
export const languageToolchainSteps: readonly string[];

/**
 * Renders the release workflow for an SDK's targets: the template with the toolchain steps the
 * targets' surface readers need (Python, then Go) before the release step.
 */
export function renderReleaseWorkflow(targetNames: readonly string[]): string;

/** The release workflows `dist/workflows/` ships, by path relative to the output directory. */
export function renderReleaseWorkflows(header: string): Array<[string, string]>;
