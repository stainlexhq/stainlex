import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoFormat } from '../interfaces/i-go-format.js';

/**
 * The `format`s Go writes, keyed `<primitive>/<format>`; every other format, and each one on a
 * surface it does not list, is refused until a pin shows it (F23; go-output-observed-v1-11).
 *
 * @remarks
 * - **Numbers keep no tag**: no field of the five pins carries `format:"int64"`, `"int32"`, `"double"`
 *   or `"float"`.
 *   - `int64` is `int64`: v2 H:resource.go:149,199@8dd4897 (spec hypeman-ebac6953-openapi.yml:1966-1968,
 *     2022-2024); v1 O:tripsforlocation.go:364@f279718 (spec onebusaway-c42d3d0a-openapi.yml:701-706).
 *   - `int32` is `int64` on v1: O:scheduleforstop.go:208@f279718 (spec :2466-2468); on v2 the
 *     same, UNCONFIRMED: no v2 pin's spec has one (M18 task 1338, design 2 §8.10).
 *   - `double` is `float64`: v2 H:resource.go:324@8dd4897 (spec :1864-1866); v1
 *     O:arrivalsanddeparturesforlocation.go:438@f279718 (spec :480-486).
 *   - `float` is `float64` on v1: O:tripsforlocation.go:360@f279718 (spec :657-663). No v2 pin.
 * - **Strings keep their tag**:
 *   - `date-time` is a `time.Time`: v2 H:build.go:115,123,214@8dd4897 (response fields only; no v2
 *     pin shows a params field); v1 L:account.go:131, authrulev2backtest.go:206@008aeaf and
 *     O:arrivalanddeparture.go:779@f279718.
 *   - `date` is a `time.Time` on v1: L:authrulev2.go:9786@008aeaf (a response field),
 *     O:scheduleforroute.go:215@f279718 (a query field); on v2 the same, UNCONFIRMED: the v2 pins
 *     write none from a spec, and their runtime reads and sends the tag (`dateLayout`).
 *   - `uuid` stays a `string` on v1: L:card.go:1203, account.go:129@008aeaf.
 *   - `byte` stays a `string` on v2: A:message.go:135@80df704 (a response field), A:message.go:109
 *     (a required params field).
 *   - `binary` is a multipart file, `io.Reader`, whose type `ParamTypeService` writes; only its tag
 *     is read here (H:build.go:247@8dd4897).
 * - L also shows `uri` and `byte` on v1, and lists of `uuid` items; none is written yet.
 */
export const goFormats: ReadonlyMap<string, IGoFormat> = new Map([
  ['integer/int64', { goType: 'int64', isTagged: false, surfaces: [GoSurface.v1, GoSurface.v2] }],
  ['integer/int32', { goType: 'int64', isTagged: false, surfaces: [GoSurface.v1, GoSurface.v2] }],
  ['number/double', { goType: 'float64', isTagged: false, surfaces: [GoSurface.v1, GoSurface.v2] }],
  ['number/float', { goType: 'float64', isTagged: false, surfaces: [GoSurface.v1] }],
  [
    'string/date-time',
    { goType: 'time.Time', isTagged: true, surfaces: [GoSurface.v1, GoSurface.v2] },
  ],
  ['string/date', { goType: 'time.Time', isTagged: true, surfaces: [GoSurface.v1, GoSurface.v2] }],
  ['string/uuid', { goType: 'string', isTagged: true, surfaces: [GoSurface.v1] }],
  ['string/byte', { goType: 'string', isTagged: true, surfaces: [GoSurface.v2] }],
  ['file/binary', { goType: 'io.Reader', isTagged: true, surfaces: [] }],
]);

/**
 * Whether v2 writes a params field whose format keeps its tag (`GoTypeService.toParamsPrimitiveType`;
 * moved here in M18 task 1338): a required, non-nullable `string` in a JSON body
 * (A's `Data` field, `format:"byte"`, A:message.go:109@80df704), and a
 * `time.Time` in a JSON body, required or not, v1's `date-time` field
 * (L:authrulev2backtest.go:204-206@008aeaf) in v2's form, UNCONFIRMED: no v2 pin shows one. Since
 * M18 task 1422 a `time.Time` in the query string too, required or not, nullable or not (`param.Opt`
 * when optional or nullable), tagged `format:"date-time"`: v1's query field
 * (O:arrivalanddeparture.go:779@f279718) in v2's form, UNCONFIRMED (ruling R37).
 *
 * @param goType - the format's Go type.
 * @param isRequiredValue - whether the field is required and not nullable.
 * @param encoding - the params struct's encoding.
 * @returns whether the field is written.
 */
export const isWrittenV2TaggedParam = (
  goType: string | null,
  isRequiredValue: boolean,
  encoding: GoParamsEncoding,
): boolean =>
  (encoding === GoParamsEncoding.json &&
    ((goType === 'string' && isRequiredValue) || goType === 'time.Time')) ||
  (encoding === GoParamsEncoding.query && goType === 'time.Time');
