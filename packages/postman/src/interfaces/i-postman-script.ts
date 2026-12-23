/** A script of a Postman event (v2.1 schema, `script`). */
export interface IPostmanScript {
  /** The script's ID. */
  id?: string;
  /** The script's MIME type; `text/javascript` when absent. */
  type?: string;
  /** The code, a line per entry or one string. */
  exec?: string | string[];
  /** A URL the code is fetched from instead. */
  src?: string;
  /** A name for the script. */
  name?: string;
}
