import { ArtefactKind } from '../enums/artefact-kind.enum.js';
import { ReadmeSectionKind } from '../enums/readme-section-kind.enum.js';
import type { ILanguageProfile } from '../ports/language-profile.port.js';

/**
 * Builds a language profile for a stub target, for specs that need a second writer beside
 * TypeScript: every name as given, every literal as `String(value)`, and nothing written beyond
 * the methods and webhook-unwrap methods it is handed; every artefact is written, a README of its
 * installation section alone.
 *
 * @param target - the stub's target name, e.g. `stub`.
 * @returns the profile.
 */
export function createStubLanguageProfile(target: string): ILanguageProfile {
  return {
    target,
    clientMethodsFilePath: 'client',
    artefactSupport: { writtenArtefacts: Object.values(ArtefactKind), owner: 'stub' },
    toMemberName: (name) => name,
    toArgumentName: (name) => name,
    toClientOptionName: (name) => name,
    isClientOptionNameFree: () => true,
    isClientNameWritable: () => true,
    isPackageNameWritable: () => true,
    toPropertyKey: (name) => name,
    toTypeName: (name) => name,
    toTitleWords: (name) => name,
    toPageAliasName: (itemName) => `${itemName}sPage`,
    toWebhookEventTypeName: (resourceClassName) => `${resourceClassName}Event`,
    toScalarLiteral: (value) => String(value),
    findWrittenStreaming: ({ streaming }) => streaming,
    listWrittenResources: () => [],
    listWrittenMethods: (methods) => [...methods],
    listCallParameters: ({ parameters }) => [...parameters],
    listWrittenWebhookMethods: ({ webhookUnwrapMethods }) => [...webhookUnwrapMethods],
    applyNamingOverrides: (model) => model,
    listWrittenModels: () => [],
    listModelOnlyResourcePaths: () => [],
    toModelOnlyFilePath: (resourcePath) => resourcePath.join('/'),
    isStreamedResponseKind: () => false,
    findResponseBodyTypeName: () => null,
    codeFenceLanguage: 'text',
    apiMdTypesLabel: 'Types:',
    hasApiMdTitle: true,
    listsModelOnlyGroupsInResourceOrder: false,
    apiMdSharedGroupHeading: null,
    nullLiteral: 'null',
    renderArrayLiteral: (itemSources) => `[${itemSources.join(', ')}]`,
    renderObjectLiteral: (fields) =>
      `{ ${fields.map(({ name, valueSource }) => `${name}: ${valueSource}`).join(', ')} }`,
    readmeSectionPlan: [ReadmeSectionKind.installation],
    renderClientConstruction: (variableName, clientClassName) =>
      `${variableName} = ${clientClassName}`,
    renderEnvironmentRead: (variable) => variable,
    renderParamsObject: (params) => params.map(({ valueSource }) => valueSource).join(', '),
    renderIteration: (itemName, iterableSource) => `each ${itemName} in ${iterableSource}`,
    renderAsyncIteration: (itemName, iterableSource) =>
      `await each ${itemName} in ${iterableSource}`,
    renderApiMdTypes: (_filePath, typeNames) => [...typeNames],
    renderApiMdMethodLine: ({ name }, { clientPath }) => `${clientPath}.${name}`,
    snippetLanguage: target,
    hasOwnSnippetCall: false,
    renderSnippet: ({ call, clientConstruction }) =>
      call === null || clientConstruction === null
        ? []
        : [clientConstruction, `${call.callee}(${call.args.join(', ')})`].join('\n'),
  };
}
