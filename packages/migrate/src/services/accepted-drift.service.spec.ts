import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type IPublicSurface,
  type ISurfaceSymbol,
  ParameterPassing,
  SurfaceSymbolKind,
  TypeScriptSurfaceReader,
} from '@stainlex/surface';
import { afterAll, describe, expect, it } from 'vitest';

import { createAcceptedDriftService } from '../adoption.wiring.js';
import { AcceptedDriftKind } from '../enums/accepted-drift-kind.enum.js';
import type { ISurfaceDriftJudgement } from '../interfaces/i-surface-drift-judgement.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-accepted-drift-'));
const service = createAcceptedDriftService();
const typescriptReader = new TypeScriptSurfaceReader();

afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

/** Writes a TypeScript SDK of one file and reads its surface as `adopt` does. */
async function readTypescript(name: string, source: string): Promise<IPublicSurface> {
  const directory = join(scratchDirectory, name);
  mkdirSync(join(directory, 'src'), { recursive: true });
  writeFileSync(join(directory, 'src', 'index.ts'), source);
  return typescriptReader.read(directory);
}

/** Judges one TypeScript SDK against another, each given as its source. */
async function judgeTypescript(
  name: string,
  before: string,
  after: string,
): Promise<ISurfaceDriftJudgement> {
  return service.judge(
    await readTypescript(`${name}-g0`, before),
    await readTypescript(`${name}-t1`, after),
  );
}

/** A Python method as the surface reader gives it, from its signature text and parameter names. */
function pythonMethod(
  path: string,
  typeText: string,
  parameterNames: readonly string[],
): ISurfaceSymbol {
  return {
    path,
    kind: SurfaceSymbolKind.method,
    typeText,
    isOptional: false,
    isNullable: false,
    parameters: parameterNames.map((name) => ({
      name,
      passing: ParameterPassing.keyword,
      typeText: '',
      isOptional: false,
    })),
    returnTypeText: typeText.split(' -> ')[1] ?? '',
    isTypeOnly: false,
    isProtected: false,
    owner: null,
    position: null,
  };
}

/** Judges one Python method against another. */
function judgePython(before: ISurfaceSymbol, after: ISurfaceSymbol): ISurfaceDriftJudgement {
  return service.judge(
    { target: 'python', symbols: [before] },
    { target: 'python', symbols: [after] },
  );
}

/** Each accepted path with its kind. */
function listKinds({ accepted }: ISurfaceDriftJudgement): Array<[string, AcceptedDriftKind]> {
  return accepted.map(({ path, kind }) => [path, kind]);
}

/** Each refused path. */
function listRefused({ refused }: ISurfaceDriftJudgement): string[] {
  return refused.map(({ path }) => path);
}

/** The promise class of an older SDK, as Stainless writes it. */
const olderPromise = `
export interface Props { response: Response }
export class APIPromise<T> extends Promise<T> {
  constructor(private parse: (props: Props) => T | PromiseLike<T>) { super(() => {}); }
  withResponse(): Promise<{ data: T; response: Response }> { throw new Error(); }
  override then<A = T, B = never>(
    onfulfilled?: ((value: T) => A | PromiseLike<A>) | undefined | null,
    onrejected?: ((reason: any) => B | PromiseLike<B>) | undefined | null,
  ): Promise<A | B> { throw new Error(); }
  override catch<TResult = never>(
    onrejected?: ((reason: any) => TResult | PromiseLike<TResult>) | undefined | null,
  ): Promise<T | TResult> { throw new Error(); }
  override finally(onfinally?: (() => void) | undefined | null): Promise<T> { throw new Error(); }
}
`;

/** The same class since its value carries the request's ID. */
const newerPromise = olderPromise
  .replace('extends Promise<T>', 'extends Promise<WithRequestID<T>>')
  .replace('=> T | PromiseLike<T>)', '=> WithRequestID<T> | PromiseLike<WithRequestID<T>>)')
  .replace(
    'response: Response }> {',
    'response: Response; request_id: string | null | undefined }> {',
  )
  .replace('(value: T)', '(value: WithRequestID<T>)')
  .replace('Promise<T | TResult>', 'Promise<WithRequestID<T> | TResult>')
  .replace('| null): Promise<T> {', '| null): Promise<WithRequestID<T>> {')
  .concat('type WithRequestID<T> = T & { _request_id?: string | null };\n');

/** An SDK whose request names a model that an answer names too. */
const sharedModel = `
export interface VolumeMount { path: string; created_at: string; kind: MountKind }
export type MountKind = 'disk' | 'memory';
export interface InstanceCreateParams { volumes?: Array<VolumeMount>; name: string }
`;

/** The same SDK with the model's form for sending, which leaves out the read-only `created_at`. */
const sendingForm = sharedModel.replace('Array<VolumeMount>', 'Array<VolumeMountParam>').concat(`
export interface VolumeMountParam { path: string; kind: MountKindParam }
export type MountKindParam = 'disk' | 'memory';
`);

describe('AcceptedDriftService on the kinds that can break code (D279)', () => {
  it('accepts the requestID of an error class, and not of a model that is named like one', async () => {
    const before = `
export class APIError extends Error { readonly status: number = 0 }
export interface PaymentError { code: string }
`;
    const after = `
export class APIError extends Error { readonly status: number = 0; readonly requestID: string | null | undefined }
export interface PaymentError { code: string; requestID: string }
`;
    const judgement = await judgeTypescript('error', before, after);

    expect(listKinds(judgement)).toEqual([
      ['APIError#requestID', AcceptedDriftKind.errorRequestId],
    ]);
    expect(listRefused(judgement)).toEqual(['PaymentError#requestID']);
  });

  it('accepts a promise whose value carries the request ID, every member of it', async () => {
    const judgement = await judgeTypescript('promise', olderPromise, newerPromise);

    expect(listRefused(judgement)).toEqual([]);
    expect(listKinds(judgement)).toEqual(
      [
        'APIPromise',
        'APIPromise#catch',
        'APIPromise#finally',
        'APIPromise#then',
        'APIPromise#withResponse',
        'APIPromise.constructor',
      ].map((path) => [path, AcceptedDriftKind.promiseRequestId]),
    );
  });

  it('refuses a promise member that changed in another way too', async () => {
    const after = newerPromise.replace('data: T;', 'data: T | null;');

    const judgement = await judgeTypescript('promise-other', olderPromise, after);

    expect(listRefused(judgement)).toEqual(['APIPromise#withResponse']);
  });

  it('accepts a type for sending, and names the field it leaves out', async () => {
    const judgement = await judgeTypescript('sending', sharedModel, sendingForm);

    expect(listRefused(judgement)).toEqual([]);
    expect(listKinds(judgement)).toEqual([
      ['InstanceCreateParams#volumes', AcceptedDriftKind.sendingType],
      ['MountKindParam', AcceptedDriftKind.addition],
      ['VolumeMountParam', AcceptedDriftKind.addition],
    ]);
    expect(judgement.accepted[0]?.description).toContain(
      'from Array<VolumeMount> to Array<VolumeMountParam>, which leaves out VolumeMountParam#created_at',
    );
  });

  it.each([
    [
      'a field of another type',
      'path: string; kind: MountKindParam',
      'path: number; kind: MountKindParam',
    ],
    [
      'a new required field',
      'path: string; kind: MountKindParam',
      'path: string; size: number; kind: MountKindParam',
    ],
    [
      'a nested type that takes less',
      "MountKindParam = 'disk' | 'memory'",
      "MountKindParam = 'disk'",
    ],
  ])('refuses a type for sending with %s', async (name, from, to) => {
    const judgement = await judgeTypescript(
      `sending-${name.replaceAll(' ', '-')}`,
      sharedModel,
      sendingForm.replace(from, to),
    );

    expect(listRefused(judgement)).toEqual(['InstanceCreateParams#volumes']);
  });

  it('accepts the options of a Python stream class, and no other new required argument', () => {
    const before = pythonMethod(
      'AsyncStream.constructor',
      '(*, cast_to: Type[_T], response: Response) -> None',
      ['cast_to', 'response'],
    );
    const optional = pythonMethod(
      'AsyncStream.constructor',
      '(*, cast_to: Type[_T], response: Response, options: FinalRequestOptions | None = ...) -> None',
      ['cast_to', 'response', 'options'],
    );
    const required = pythonMethod(
      'AsyncStream.constructor',
      '(*, cast_to: Type[_T], response: Response, options: FinalRequestOptions) -> None',
      ['cast_to', 'response', 'options'],
    );

    expect(listKinds(judgePython(before, optional))).toEqual([
      ['AsyncStream.constructor', AcceptedDriftKind.streamOptions],
    ]);
    expect(listRefused(judgePython(before, required))).toEqual(['AsyncStream.constructor']);
  });
});

describe('AcceptedDriftService on the kinds that break no code', () => {
  it('accepts an added optional argument, and one that takes any value now (D277)', () => {
    const before = pythonMethod(
      'BaseModel#model_dump',
      '(*, mode: str = ..., context: Dict[str, Any] | None = ...) -> Dict[str, Any]',
      ['mode', 'context'],
    );
    const after = pythonMethod(
      'BaseModel#model_dump',
      '(*, mode: str = ..., context: Any | None = ..., exclude_computed_fields: bool = ...) -> Dict[str, Any]',
      ['mode', 'context', 'exclude_computed_fields'],
    );

    expect(listKinds(judgePython(before, after))).toEqual([
      ['BaseModel#model_dump', AcceptedDriftKind.optionalArgument],
    ]);
  });

  it.each([
    ['removed', '(*, timeout: float = ...) -> None'],
    ['renamed', '(*, mode_name: str = ..., timeout: float = ...) -> None'],
    ['made required', '(*, mode: str, timeout: float = ...) -> None'],
    ['of another type', '(*, mode: int = ..., timeout: float = ...) -> None'],
  ])('refuses an argument that is %s, beside an added optional one', (_case, typeText) => {
    const before = pythonMethod('Client#run', '(*, mode: str = ...) -> None', ['mode']);

    const judgement = judgePython(before, pythonMethod('Client#run', typeText, []));

    expect(judgement.accepted).toEqual([]);
    expect(listRefused(judgement)).toEqual(['Client#run']);
  });

  it('accepts an added optional request setting, its type text and its field', async () => {
    const before = 'export type RequestOptions = { method?: string; timeout?: number };\n';
    const after = `
export class Stream {}
export type RequestOptions = { __streamClass?: typeof Stream; method?: string; timeout?: number };
`;
    const judgement = await judgeTypescript('settings', before, after);

    expect(listRefused(judgement)).toEqual([]);
    expect(listKinds(judgement)).toEqual([
      ['RequestOptions', AcceptedDriftKind.optionalArgument],
      ['RequestOptions#__streamClass', AcceptedDriftKind.addition],
      ['Stream', AcceptedDriftKind.addition],
    ]);
  });

  it('refuses a request setting whose type changed beside an added one', async () => {
    const judgement = await judgeTypescript(
      'settings-other',
      'export type RequestOptions = { timeout?: number };\n',
      'export type RequestOptions = { retries?: number; timeout?: string };\n',
    );

    expect(listRefused(judgement)).toEqual(['RequestOptions', 'RequestOptions#timeout']);
  });

  it('accepts a new name and any other change that the rules judge no break', async () => {
    const before = 'export class Client { private _options = 1; protected send(): void {} }\n';
    const after = 'export class Client { protected _options = 1; send(): void {} }\n';

    const judgement = await judgeTypescript('compatible', before, after);

    expect(listKinds(judgement)).toEqual([
      ['Client#_options', AcceptedDriftKind.addition],
      ['Client#send', AcceptedDriftKind.optionalArgument],
    ]);
  });

  it('refuses a removed and a renamed symbol', async () => {
    const judgement = await judgeTypescript(
      'removed',
      'export const limit = 1;\nexport interface Old { a: string }\n',
      'export interface New { a: string }\n',
    );

    expect(judgement.accepted).toEqual([]);
    expect(listRefused(judgement)).toEqual(['New', 'limit']);
  });
});
