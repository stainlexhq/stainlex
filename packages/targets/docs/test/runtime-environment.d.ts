/**
 * The one file a generated site has beside the runtime and this checkout does not. It is declared here so that the
 * package's `tsc` and ESLint can read `runtime/`, and outside `runtime/` because that whole folder ships. The docs
 * e2e suite type-checks the runtime inside a real site, where `sdk.json` is there.
 */

/** The SDK document `stainlex build` writes beside the runtime: there is none here, and so no value. */
declare module '*/sdk.json' {
  const sdkJson: never;
  export default sdkJson;
}
