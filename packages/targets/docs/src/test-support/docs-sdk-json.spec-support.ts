import type {
  IDocsMethod,
  IDocsResource,
  IDocsSdkJson,
  IDocsSnippetSet,
} from '../../runtime/interfaces/i-docs-sdk-json.js';
import type { IReferenceScope } from '../../runtime/interfaces/i-reference-scope.js';
import { locateModels } from '../../runtime/lib/model-locations.js';

/** Builds one method the way `SdkJsonService` names it. */
function buildMethod(resourcePath: string, name: string): IDocsMethod {
  return {
    name,
    title: name,
    stainlessPath: `(resource) ${resourcePath} > (method) ${name}`,
    httpMethod: 'get',
    endpoint: `get /${resourcePath.replaceAll('.', '/')}`,
    summary: `${name} summary`,
    description: null,
    deprecated: false,
    security: [],
    errorResponses: [],
  };
}

/** Builds one resource with the given methods and sub-resources. */
export function buildResource(
  path: string,
  methodNames: readonly string[],
  subresources: readonly IDocsResource[] = [],
): IDocsResource {
  const name = path.split('.').at(-1) ?? path;
  return {
    name,
    title: name,
    stainlessPath: `(resource) ${path}`,
    methods: Object.fromEntries(methodNames.map((method) => [method, buildMethod(path, method)])),
    models: {},
    subresources: Object.fromEntries(subresources.map((resource) => [resource.name, resource])),
  };
}

/** Builds an SDK document over the given top-level resources, with one default snippet per method and language. */
export function buildSdkJson(
  resources: readonly IDocsResource[],
  languages: readonly string[],
): IDocsSdkJson {
  const methodPaths: string[] = [];
  const collect = (resource: IDocsResource): void => {
    Object.values(resource.methods).forEach((method) => methodPaths.push(method.stainlessPath));
    Object.values(resource.subresources).forEach(collect);
  };
  resources.forEach(collect);
  const snippets: Record<string, Record<string, IDocsSnippetSet>> = {};
  const decls: Record<string, Record<string, { qualified: string }>> = {};
  for (const language of languages) {
    const snippetKeys =
      language === 'http' ? ['http.curl', 'http.powershell'] : [`${language}.default`];
    for (const key of snippetKeys) {
      snippets[key] = Object.fromEntries(
        methodPaths.map((path) => [path, { default: { content: `// ${key}: ${path}` } }]),
      );
    }
    // HTTP has no call: its declarations hold trees only, which the specs that need them add.
    decls[language] =
      language === 'http'
        ? {}
        : Object.fromEntries(methodPaths.map((path) => [path, { qualified: `client.call` }]));
  }
  return {
    name: 'Petstore',
    security_schemes: [],
    metadata: {},
    snippetResponses: { http: {} },
    resources: Object.fromEntries(resources.map((resource) => [resource.name, resource])),
    snippets,
    decls,
    docs: { languages },
  };
}

/** The slice most specs read: `pets` with two methods and a `toys` sub-resource, and `store` with one. */
export function buildPetstoreSdkJson(): IDocsSdkJson {
  return buildSdkJson(
    [
      buildResource('pets', ['create', 'list'], [buildResource('pets.toys', ['retrieve'])]),
      buildResource('store', ['inventory']),
    ],
    ['typescript', 'python', 'http'],
  );
}

/** Builds what a Markdown twin is printed with: the reference under `/api` of a site under `/docs`. */
export function buildTwinScope(sdk: IDocsSdkJson, language: string): IReferenceScope {
  return {
    sdk,
    language,
    basePath: '/api',
    modelLocations: locateModels(sdk),
    toHref: (path) => `/docs${path}/index.md`,
  };
}

/**
 * Builds a large API: `resourceCount` resources of `methodsPerResource` methods each, to measure the routes and a
 * build at scale.
 */
export function buildLargeSdkJson(
  resourceCount: number,
  methodsPerResource: number,
  languages: readonly string[],
): IDocsSdkJson {
  const methodNames = Array.from(
    { length: methodsPerResource },
    (_, index) => `method${String(index)}`,
  );
  const resources = Array.from({ length: resourceCount }, (_, index) =>
    buildResource(`resource${String(index)}`, methodNames),
  );
  return buildSdkJson(resources, languages);
}
