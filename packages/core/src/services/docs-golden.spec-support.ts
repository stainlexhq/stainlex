import { createHash } from 'node:crypto';

import type {
  ISdkJson,
  ISdkJsonMethod,
  ISdkJsonModel,
  ISdkJsonResource,
} from '@stainlex/writer-kit';

/** The most an `sdk.json` golden may weigh; a larger one is pinned by its summary (`summarizeSdkJson`). */
export const sdkJsonGoldenLimitBytes = 1_000_000;

/** How much of a digest a summary shows: enough to tell two versions of one entry apart. */
const shortDigestLength = 12;

/**
 * Digests a value's JSON.
 *
 * @param value - an `sdk.json` part.
 */
function digest(value: object): string {
  const hash = createHash('sha256').update(JSON.stringify(value)).digest('hex');
  return hash.slice(0, shortDigestLength);
}

/**
 * Digests the entries of a map that belong to one path: its own, and those below it.
 *
 * @param entries - a map of `sdk.json` keyed by `stainlessPath`.
 * @param stainlessPath - a method's or a model's path.
 * @returns the number of entries and their digest, or `none`.
 */
function digestBelow(entries: Readonly<Record<string, object>>, stainlessPath: string): string {
  const own = Object.entries(entries).filter(
    ([path]) => path === stainlessPath || path.startsWith(`${stainlessPath} > `),
  );
  return own.length === 0 ? 'none' : `${String(own.length)} ${digest(own)}`;
}

/** Describes a method: its endpoint, its call in each language, and digests of what its page is rendered from. */
function summarizeMethod(sdkJson: ISdkJson, method: ISdkJsonMethod): string[] {
  const { stainlessPath } = method;
  const declarations = Object.entries(sdkJson.decls).map(([language, entries]) => {
    const own = entries[stainlessPath];
    const call = own !== undefined && 'qualified' in own ? ` ${String(own.qualified)}` : '';
    return `    ${language}:${call} [${digestBelow(entries, stainlessPath)}]`;
  });
  const samples = Object.entries(sdkJson.snippets).map(
    ([key, entries]) => `${key} [${digestBelow(entries, stainlessPath)}]`,
  );
  return [
    `  ${stainlessPath}: ${method.endpoint}, ${JSON.stringify(method.title)} [${digest(method)}]`,
    ...declarations,
    `    samples: ${samples.join(', ')}`,
  ];
}

/** Describes a model: digests of its declarations. */
function summarizeModel(sdkJson: ISdkJson, { stainlessPath }: ISdkJsonModel): string {
  const declarations = Object.entries(sdkJson.decls).map(
    ([language, entries]) => `${language} [${digestBelow(entries, stainlessPath)}]`,
  );
  return `  ${stainlessPath}: ${declarations.join(', ')}`;
}

/** Describes a resource, its models and methods, and then its sub-resources. */
function summarizeResource(sdkJson: ISdkJson, resource: ISdkJsonResource): string[] {
  return [
    `${resource.stainlessPath}: ${JSON.stringify(resource.title)}`,
    ...Object.values(resource.models).map((model) => summarizeModel(sdkJson, model)),
    ...Object.values(resource.methods).flatMap((method) => summarizeMethod(sdkJson, method)),
    ...Object.values(resource.subresources).flatMap((child) => summarizeResource(sdkJson, child)),
  ];
}

/**
 * Describes an `sdk.json` that is too large to commit: the hash of the file, and a line or two per page of the API
 * reference, each with digests, so a change shows which method or model it is in.
 *
 * @param text - the file's text.
 * @returns the summary, with LF line ends and a trailing LF.
 */
export function summarizeSdkJson(text: string): string {
  const sdkJson = JSON.parse(text) as ISdkJson;
  return [
    `sdk.json: ${String(Buffer.byteLength(text))} bytes, SHA-256 ${createHash('sha256').update(text).digest('hex')}`,
    `languages: ${sdkJson.docs.languages.join(', ')}`,
    `security: ${sdkJson.security_schemes.map(({ name }) => name).join(', ')}`,
    ...Object.entries(sdkJson.metadata).map(
      ([language, metadata]) => `package: ${language} [${digest(metadata)}]`,
    ),
    '',
    ...Object.values(sdkJson.resources).flatMap((resource) => summarizeResource(sdkJson, resource)),
    '',
  ].join('\n');
}
