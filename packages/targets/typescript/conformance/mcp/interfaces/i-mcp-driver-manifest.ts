import type { IConformanceMethodName } from '../../src/interfaces/i-conformance-method-name';

/**
 * What the driver needs to start the generated server and call its tools.
 *
 * @remarks
 * Mirrors `IMcpDriverManifest` in `@stainlex/writer-kit` (see `src/interfaces/i-json-value.ts` for why the template
 * keeps its own copy).
 */
export interface IMcpDriverManifest {
  /** The compiled server's entry point, relative to the fixture root. */
  serverEntryPath: string;
  /** The environment variable the server reads the API's base URL from. */
  baseUrlVariable: string;
  /** The code tool's name. */
  codeToolName: string;
  /** The SDK's methods, by neutral name. */
  methods: IConformanceMethodName[];
}
