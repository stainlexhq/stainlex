import type { CliShapeKind } from '../enums/cli-shape-kind.enum.js';

/** One method the CLI leaves out with a Warning. */
export interface ICliLeftOutMethod {
  /** Why, which names both its row and its kind of shape. */
  kind:
    | CliShapeKind.unsupportedMethodType
    | CliShapeKind.unsupportedCookie
    | CliShapeKind.unsupportedContentType;
  /** The command it would have been, as the user would type it. */
  command: string;
  /** The media type no command can send, for a request body; else `null`. */
  mediaType: string | null;
  /** The method's config path. */
  configPath: string;
  /** Its spec node when no config key declares it, else `null`. */
  specPointer: string | null;
}
