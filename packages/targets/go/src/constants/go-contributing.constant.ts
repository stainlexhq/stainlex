/**
 * Writes `CONTRIBUTING.md` for a Go SDK (F23, F34), so the README's `See [the contributing
 * documentation](./CONTRIBUTING.md)` link resolves (L README.md:446-448@0.116.0, K README.md:399-401,
 * H README.md:515-517).
 *
 * @param clientName - the client's name, for the title.
 * @returns the file's text. UNCONFIRMED: no pinned Go repository holds a `CONTRIBUTING.md`, so the
 *   prose and headings are stainlex's own. It names only what the SDK has: the scripts the writer
 *   writes (`GoScriptsService`: `bootstrap`, `format`, `lint`, `mock`, `test`, as L, K, O and H list
 *   under `scripts/`) and `lib/`, which every pinned repository carries as `lib/.keep` for custom code.
 */
export function renderGoContributingGuide(clientName: string): string {
  return `${[
    `# Contributing to the ${clientName} Go library`,
    [
      '## Setting up',
      'Install Go, clone the repository, then run the bootstrap script from its root:',
      ['```sh', './scripts/bootstrap', '```'].join('\n'),
    ].join('\n\n'),
    [
      '## Scripts',
      'Run these from the repository root:',
      [
        '- `./scripts/bootstrap` tidies the module and installs its dependencies.',
        '- `./scripts/format` formats the code with `gofmt -s -w .`.',
        '- `./scripts/lint` builds every package and checks that every test compiles.',
        '- `./scripts/mock` starts the mock server on its own.',
        '- `./scripts/test` runs `go test ./...` against a mock server, starting one if `TEST_API_BASE_URL` is not set.',
      ].join('\n'),
    ].join('\n\n'),
    [
      '## Adding your own code',
      'Most of this repository is generated from the API description, and a regeneration overwrites it. Put hand-written code in the `lib/` directory rather than editing generated files.',
    ].join('\n\n'),
  ].join('\n\n')}\n`;
}
