import {
  type IMethodModel,
  type IParameterModel,
  isPositionalArgument,
  ParameterLocation,
  PrimitiveKind,
  RequestEncoding,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

/**
 * How a generated test writes the file it uploads (F15): the SDK's own `toFile` over a small text
 * buffer. The M2b plan pins it as the form the reference SDK's tests use (task 69); the wiki's M2b
 * reads record it as pinned, not re-read at the tag (AN-M2b 12, UNCONFIRMED). Every test uploads
 * this one file.
 */
export const fileTestValueCode = "await toFile(Buffer.from('# my file contents'), 'README.md')";

/**
 * What a caller may pass as a raw body, one sent as its bytes under the operation's media type:
 * what hypeman-ts takes, text, bytes or a `Blob` (`src/resources/volumes.ts:61-79`, H-M7 4), and what
 * the SDK takes wherever a file goes, such as the read stream that method's own example passes and
 * hypeman's type refuses. The runtime sends each of them (`isRawBody`, `bufferBinaryBody`; a string,
 * as the method sets a `Content-Type`).
 */
const rawBodyTypeCode = 'string | ArrayBuffer | ArrayBufferView | Blob | DataView | Uploadable';

/** The encodings whose body is one file parameter sent as its bytes. */
const rawBodyEncodings: ReadonlyArray<RequestEncoding | null> = [
  RequestEncoding.binary,
  RequestEncoding.ndjson,
];

/**
 * Writes the type of a raw body's argument (F15), which takes more than a file in a form does.
 *
 * @param method - the method.
 * @param parameter - one of its positional parameters.
 * @returns the type as TypeScript, or `null` for a parameter that is not a raw body.
 */
export const renderRawBodyType = (
  method: IMethodModel,
  parameter: IParameterModel,
): string | null =>
  rawBodyEncodings.includes(method.requestEncoding) && parameter.location === ParameterLocation.body
    ? rawBodyTypeCode
    : null;

/**
 * Lists the types directly inside a type, where a file may sit: a list's items, an object's
 * properties, extra keys and parts no object can merge, and a union's variants.
 *
 * @param type - the type.
 * @returns the types inside it; none for a scalar, an enum, a constant or a declared model.
 */
const listInnerTypes = (type: TypeReference): readonly TypeReference[] => {
  if (type.kind === TypeReferenceKind.array) {
    return [type.items];
  }
  if (type.kind === TypeReferenceKind.union) {
    return type.variants.map((variant) => variant.type);
  }
  if (type.kind !== TypeReferenceKind.object) {
    return [];
  }
  const { additionalProperties } = type;
  return [
    ...type.properties.map((property) => property.type),
    ...(additionalProperties === null ? [] : [additionalProperties]),
    ...type.unmergedTypes,
  ];
};

/**
 * Tells whether a type holds a file at any depth (F15): a file primitive, or one inside a list, an
 * object's properties or extra keys, a part no object can merge, or a union variant.
 *
 * @param type - the type.
 * @returns `true` when the type is or holds a file.
 * @remarks
 * A declared model is not looked into: a declared model holding a file in a multipart body is
 * refused (`fileInDeclaredModel`), and nowhere else is a file typed, so no written model holds one.
 */
export const holdsFile = (type: TypeReference): boolean =>
  (type.kind === TypeReferenceKind.primitive && type.primitive === PrimitiveKind.file) ||
  listInnerTypes(type).some(holdsFile);

/**
 * Tells whether any of some methods has a parameter that holds a file, so the file writing their
 * signatures, params types or tests uses `Uploadable` or `toFile`.
 *
 * @param methods - the methods.
 * @returns `true` when one does.
 */
export const isFileSent = (methods: readonly IMethodModel[]): boolean =>
  methods.some((method) => method.parameters.some((parameter) => holdsFile(parameter.type)));

/**
 * Tells whether any of some methods takes a positional argument that holds a file, so a file that
 * writes only their signatures, not their params types, names `Uploadable` (F15). `src/client.ts` is
 * such a file: a `$client` method's params type lives in `top-level.ts`, so a file inside the params
 * is typed there, and only a positional file, such as a binary body, is typed in the signature.
 *
 * @param methods - the methods.
 * @returns `true` when one does.
 */
export const isFileArgumentSent = (methods: readonly IMethodModel[]): boolean =>
  methods.some((method) =>
    method.parameters.some(
      (parameter) => isPositionalArgument(parameter) && holdsFile(parameter.type),
    ),
  );
