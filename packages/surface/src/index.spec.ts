import { describe, expect, expectTypeOf, it } from 'vitest';

import * as surfaceModule from './index.js';
import {
  CompatibilityVerdict,
  ParameterPassing,
  SurfaceChangeKind,
  SurfaceSymbolKind,
  typescriptBaselineTests,
  type IBaselineTestFailure,
  type IBaselineTestLayout,
  type IPublicSurface,
  type ISurfaceChange,
  type ISurfaceParameter,
  type ISurfaceReader,
  type ISurfaceSymbol,
} from './index.js';

const createParameter: ISurfaceParameter = {
  name: 'body',
  typeText: 'MessageCreateParams',
  passing: ParameterPassing.positional,
  isOptional: false,
};

const createSymbol: ISurfaceSymbol = {
  path: 'Client.messages.create',
  kind: SurfaceSymbolKind.method,
  typeText: 'Promise<Message>',
  isOptional: false,
  isNullable: false,
  parameters: [createParameter],
  returnTypeText: 'Promise<Message>',
  isTypeOnly: false,
  isProtected: false,
  owner: null,
  position: null,
};

/** A reader that returns one fixed surface, proving the port can be implemented from the exports. */
class FixedSurfaceReader implements ISurfaceReader {
  readonly target = 'typescript';

  readonly baselineTests: IBaselineTestLayout = typescriptBaselineTests;

  /**
   * Reads no failures: a fixed reader has no check tool.
   *
   * @returns no failures.
   */
  parseCheckFailures(): IBaselineTestFailure[] {
    return [];
  }

  /**
   * Returns the fixed surface, whatever the directory.
   *
   * @param sdkDirectory - the SDK's directory, which a fixed reader does not read.
   * @returns a surface holding the one `create` symbol.
   */
  read(sdkDirectory: string): Promise<IPublicSurface> {
    return Promise.resolve({ target: `${this.target}:${sdkDirectory}`, symbols: [createSymbol] });
  }
}

describe('@stainlex/surface', () => {
  it('exports the enums, the exception and the readers at runtime', () => {
    expect(Object.keys(surfaceModule).sort()).toEqual([
      'BaselineCheckOutputUnreadableException',
      'BaselineCheckUnavailableException',
      'BaselineCompileCheckService',
      'BreakingClassifierService',
      'CompatibilityVerdict',
      'GoCompatibilityRules',
      'GoSurfaceReader',
      'ParameterPassing',
      'PythonCompatibilityRules',
      'PythonSurfaceReader',
      'SurfaceChangeKind',
      'SurfaceClassificationException',
      'SurfaceDeclarationKind',
      'SurfaceDiffService',
      'SurfaceExtractionException',
      'SurfaceMemberKind',
      'SurfaceSymbolKind',
      'TypeScriptCompatibilityRules',
      'TypeScriptSurfaceReader',
      'buildSurfaceBreakDiagnostic',
      'compareOrdinal',
      'describeSurfaceChange',
      'describeTypeText',
      'extractSurface',
      'goBaselineCheckCommands',
      'goBaselineTests',
      'goGoldenToolchainVersion',
      'identifyDeclaration',
      'pairByKey',
      'parseGoCheckFailures',
      'parsePyrightCheckFailures',
      'parseTscCheckFailures',
      'pythonBaselineCheckCommands',
      'pythonBaselineTests',
      'pythonGoldenInterpreterVersion',
      'readBaselineTestFiles',
      'resolveToolInvocation',
      'scratchSeedExclusions',
      'typescriptBaselineTests',
    ]);
  });

  it('exports the parameter passings, change kinds and verdicts the design names', () => {
    expect(Object.values(ParameterPassing)).toEqual(['positional', 'keyword', 'rest']);
    expect(Object.values(SurfaceChangeKind)).toEqual([
      'added',
      'removed',
      'changed',
      'renamed',
      'ownerMoved',
    ]);
    expect(Object.values(CompatibilityVerdict)).toEqual(['breaking', 'additive', 'neutral']);
  });

  it('exports the neutral symbol kinds', () => {
    expect(Object.values(SurfaceSymbolKind)).toEqual([
      'class',
      'interface',
      'typeAlias',
      'enum',
      'function',
      'method',
      'property',
      'constant',
      'variable',
      'namespace',
    ]);
  });

  it('exports a reader port that an adapter implements', async () => {
    const reader: ISurfaceReader = new FixedSurfaceReader();

    const surface = await reader.read('/sdk');

    expect(surface.target).toBe('typescript:/sdk');
    expect(surface.symbols).toEqual([createSymbol]);
    expectTypeOf<ReturnType<ISurfaceReader['read']>>().toEqualTypeOf<Promise<IPublicSurface>>();
  });

  it('exports a change that names both paths of a rename', () => {
    const renamed: ISurfaceChange = {
      kind: SurfaceChangeKind.renamed,
      path: 'Client.messages.send',
      renamedFrom: 'Client.messages.create',
      base: createSymbol,
      head: { ...createSymbol, path: 'Client.messages.send' },
    };

    expect(renamed.renamedFrom).toBe('Client.messages.create');
    expectTypeOf<ISurfaceChange['base']>().toEqualTypeOf<ISurfaceSymbol | null>();
    expectTypeOf<ISurfaceSymbol['parameters']>().toEqualTypeOf<ISurfaceParameter[]>();
  });
});
