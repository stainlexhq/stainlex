/** A fixture whose generated Go tests the end-to-end suite runs against Prism. */
export interface IGoGeneratedTestsFixture {
  /** Its name, for the titles and the scratch folder. */
  name: string;
  /** Its folder, holding `openapi.yml` and the config. */
  directory: string;
  /** The module path its config sets. */
  modulePath: string;
  /** What the staging adds to the config: the README examples it does not set. */
  addedConfig: string;
  /** The endpoint tests of the SDK's root package, which must each pass, and no other there. */
  endpointTests: readonly string[];
  /** The endpoint test that must fail when nothing serves the mock. */
  controlTest: string;
}
