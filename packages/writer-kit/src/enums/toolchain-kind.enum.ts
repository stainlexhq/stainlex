/**
 * The kinds of toolchain a target's external command can run on, which decide how the executable is
 * found (see `IToolchain`).
 *
 * @remarks
 * `nodePackage` is stainlex's own Node and the packages installed with it, so it is always present.
 * `npm` is the npm CLI script shipped with that Node, run by it. The others are programs on the
 * user's machine, resolved from an environment variable or `PATH`.
 */
export enum ToolchainKind {
  nodePackage = 'nodePackage',
  python = 'python',
  uv = 'uv',
  go = 'go',
  /**
   * Deno, which runs a monitor's check scripts in the script sandbox (F48, M8 task 716): resolved like
   * `go`, from its variable or `PATH`.
   */
  deno = 'deno',
  /**
   * npm, which packs the TypeScript artefact of a preview (M6 task 587). It resolves to npm's CLI
   * script, not to an executable: the caller runs it with the `nodePackage` Node, because Windows
   * installs `npm` as a `.cmd` file that is never started without a shell.
   */
  npm = 'npm',
  /**
   * pnpm and Yarn, which install and build a user's docs site that uses them (M20 task 1553). On Windows
   * each may resolve to its Node script, as `npm` does, for the same reason.
   */
  pnpm = 'pnpm',
  yarn = 'yarn',
  /**
   * bash, which runs a generated TypeScript SDK's own `scripts/bootstrap` and `scripts/build-all`
   * before a preview packs it (M6 task 587).
   */
  bash = 'bash',
  /**
   * The Python type checker (M5 task 427, F22 acceptance 5): the executable on `PATH`, or the npm
   * package's `index.js`, a Node script, named by its variable (stack decisions v3, S10).
   */
  pyright = 'pyright',
  /**
   * A program a conformance driver's prepare command built inside the fixture root: its `command`
   * is the absolute path of that program, run directly with no toolchain in front of it (controller
   * ruling ON-11). It is never resolved through `IToolchain`. Unconfirmed name.
   */
  builtBinary = 'builtBinary',
}
