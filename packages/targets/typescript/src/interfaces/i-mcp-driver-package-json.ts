/** The `package.json` at the root of an MCP conformance fixture: what the generated server is installed with. */
export interface IMcpDriverPackageJson {
  /** A name nobody reads. */
  name: string;
  /** Never published. */
  private: true;
  /** The server's packages and the SDK, name to version. */
  dependencies: Readonly<Record<string, string>>;
  /** The declarations the server compiles against. */
  devDependencies: Readonly<Record<string, string>>;
}
