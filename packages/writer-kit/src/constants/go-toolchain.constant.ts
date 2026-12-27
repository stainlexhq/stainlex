/**
 * The Go toolchain stainlex's Go output is checked with, as `go env GOVERSION` prints it.
 *
 * @remarks
 * - The Go surface reader prints type text with `go/printer`, whose output can differ between Go
 *   releases, so a golden holds only for this version (F41 note, 2026-11-11). The reader itself runs
 *   on whatever `go` `IToolchain` resolves; one run reads a base and a head with that one toolchain.
 * - The Go AST merge (F37, M6 task 563) formats a merged file with this version's `gofmt` only, so
 *   the merged bytes never depend on the machine (P3).
 * - CI installs the same version (`.github/actions/setup-toolchains/action.yml`).
 */
export const goGoldenToolchainVersion = 'go1.27.3';

/**
 * Variables that make a `go` command unable to download anything: `GOPROXY=off` refuses a module,
 * `GONOPROXY=none` refuses it for the modules a user's `GOPRIVATE` names too (Go fetches those straight from their
 * repository, whatever `GOPROXY` says), and `GOTOOLCHAIN=local` stops `go` fetching another toolchain.
 */
export const goNoDownloadEnvironment: Readonly<Record<string, string>> = {
  GOPROXY: 'off',
  GONOPROXY: 'none',
  GOTOOLCHAIN: 'local',
};

/**
 * Variables every `go` command stainlex runs gets on top of its environment, so the command never
 * reaches the network or a toolchain the user did not install ({@link goNoDownloadEnvironment}),
 * `GOWORK=off` ignores any workspace above the directory, and `CGO_ENABLED=0` needs no C compiler.
 */
export const goOfflineEnvironment: Readonly<Record<string, string>> = {
  ...goNoDownloadEnvironment,
  GOWORK: 'off',
  CGO_ENABLED: '0',
};

/** What `go` prints when `GOPROXY=off` and a module it needs is not in the module cache. */
export const goCacheMissPattern = /module lookup disabled by GOPROXY=off/u;

/** What `go` prints when `GOTOOLCHAIN=local` and `go.mod` asks for a newer toolchain than the installed one. */
export const goToolchainMissPattern = /requires go >= .*GOTOOLCHAIN=local/u;
