import type { IPythonAnnotation } from './i-python-annotation.js';

/**
 * A params value the SDK sends in a format: its annotation without the format, and the format.
 * `Annotated[<value>, PropertyInfo(format="<format>")]` is the whole annotation; a field renamed
 * on the wire adds its alias to the same `PropertyInfo`, `PropertyInfo(alias="dateEnd",
 * format="iso8601")` (`CP src/cloudflare/types/radar/annotation_list_params.py:59,77@528eb8e8`).
 */
export interface IPythonFormattedValue {
  /** The value's annotation, such as `Union[str, datetime]`. */
  value: IPythonAnnotation;
  /** The `PropertyInfo` format, such as `iso8601`. */
  format: string;
}
