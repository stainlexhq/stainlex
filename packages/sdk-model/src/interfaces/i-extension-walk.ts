import type { SpecNodeKind } from '../enums/spec-node-kind.enum.js';
import type { IExtensionSite } from './i-extension-site.js';

/**
 * What one walk over a spec's objects has found so far.
 */
export interface IExtensionWalk {
  /** Every catalogued or `x-stainless-*` key found, in document order. */
  sites: IExtensionSite[];
  /** The `$ref` of every schema a request body's media type points at, such as `#/components/schemas/Create`. */
  requestBodyReferences: Set<string>;
  /**
   * Every `$ref` a parameter's schema is written as: the component schema it names holds the
   * pagination-property placement too, as the parameter's own schema does.
   */
  parameterSchemaReferences: Set<string>;
  /**
   * The pointer of each operation's success response (its first `2xx` or `2XX` status), and of the
   * `components.responses` entry it `$ref`s: the responses whose media types the SDK model reads.
   */
  successResponsePointers: Set<string>;
  /**
   * The pointer of every schema a valid `x-stainless-override-schema` replaces (F8): an extension
   * at or beneath one, outside its override, is never read by generation. A lookup only.
   */
  overriddenPointers: Set<string>;
  /**
   * The kind of every node that uses a component schema, by the component's `$ref` (such as
   * `'#/components/schemas/X'` to `[property, unionVariant]`): the node holding the `$ref`, or, for a
   * lone `allOf` entry, the schema whose one entry it is (M2a task 9). A component's skip and
   * deprecation are read only where every use is one the SDK model reads them for. A lookup only.
   */
  useReferences: Map<string, SpecNodeKind[]>;
  /**
   * The pointer of every schema that holds an `allOf`, to its kind: what an `allOf` entry's
   * `x-stainless-skip: true` skips (ruling 9-a). A lookup only.
   */
  allOfOwnerKinds: Map<string, SpecNodeKind>;
  /** The pointer of every path parameter's own schema, whose skip naming typescript is not read. A lookup only. */
  pathParameterSchemaPointers: Set<string>;
  /**
   * The pointer of every `oneOf` or `anyOf` entry the SDK model does not build as a union variant:
   * the sole non-null entry of a union with no `discriminator`, which the union collapses to, and
   * an `anyOf` entry beside a `oneOf`, which is not read. A use there is recorded as `schema`
   * (fix round 1, C1). A lookup only.
   */
  collapsedVariantPointers: Set<string>;
  /**
   * The pointer of the first `content` media type's schema of every parameter written without a
   * `schema`: the schema the SDK model types the parameter from, so it is read as the parameter's
   * own schema (fix round 3, N1). A lookup only.
   */
  parameterContentSchemaPointers: Set<string>;
  /**
   * The pointer of every key beginning with a foreign vendor's prefix, by prefix, in document order:
   * keys `build` never reads, reported once per prefix (task 1506).
   */
  foreignKeyPointers: Map<string, string[]>;
}
