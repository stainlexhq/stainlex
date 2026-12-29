/**
 * Lists what a Workers runtime, or a bundle's data module, holds that Workers cannot run: a Node built-in import, a
 * `require` or `__require` call, `eval`, `new Function`, `Buffer`, `process` or `setImmediate`.
 *
 * @returns one finding per problem; empty when the text is clean.
 */
export function scanWorkersRuntime(runtime: string): string[];

/**
 * Builds a Workers runtime from one entry and refuses it when it imports or `require`s a Node built-in, calls
 * `__require`, `eval` or `new Function`, or names `Buffer`, `process` or `setImmediate`.
 *
 * @throws Error naming the entry and every finding; nothing is written then.
 */
export function buildWorkersRuntime(entryPoint: string, outFile: string): Promise<void>;

/** Builds a Node runtime from one entry, as the Lambda runner's: Node built-ins stay imports. */
export function buildLambdaRuntime(entryPoint: string, outFile: string): Promise<void>;

/**
 * Builds both prebuilt runtimes, `<outDirectory>/aws-lambda/index.mjs` and
 * `<outDirectory>/cloudflare-workers/index.mjs`, the same bytes on every run.
 *
 * @throws Error when the Workers runtime fails its scan.
 */
export function buildMonitorRuntimes(outDirectory: string): Promise<void>;
