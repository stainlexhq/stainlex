/**
 * What a type read back from a generated SDK's source is, whichever language wrote it (F45, M20 task
 * 1570).
 */
export enum GeneratedTypeKind {
  /** A built-in with no parts: `string`, `str`, `int64`, `None`. */
  scalar = 'scalar',
  /** One literal value: `'open'`, or an argument of Python's `Literal`. */
  literal = 'literal',
  /** A list: `Array<T>`, `List[T]`, `[]T`. Its one part is the item. */
  array = 'array',
  /** A map: `Record<K, V>`, `Dict[K, V]`, `map[K]V`. Its parts are the key, then the value. */
  map = 'map',
  /** A named type, with its type arguments as parts: `Account`, `param.Opt[string]`. */
  reference = 'reference',
  /** `A | B`, `Union[A, B]`: its parts are the variants. */
  union = 'union',
  /** `A & B`: its parts are the types met. */
  intersection = 'intersection',
  /** An object type written in place, with its members. */
  object = 'object',
  /** Go's `*T`. Its one part is the type pointed to. */
  pointer = 'pointer',
}
