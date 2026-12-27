import { ReadmeSectionKind } from '@stainlex/writer-kit';

/**
 * The lines of the CLI README sections whose text needs no name but the CLI's own: `{{binary}}` is its
 * binary, `{{sdk}}` the Go SDK's module path (F30, M10 task 811). The other sections, and every example that
 * calls the API, are `CliReadmeService`'s.
 */
export const cliReadmeText: Readonly<Partial<Record<ReadmeSectionKind, readonly string[]>>> = {
  [ReadmeSectionKind.runningLocally]: [
    '### Running locally',
    '',
    'After you clone this repository, download its modules and run the CLI, from its root:',
    '',
    '```sh',
    './scripts/bootstrap',
    './scripts/run --help',
    '```',
    '',
    'Until the Go SDK `{{sdk}}` is published, the first script fails. Build with your local copy of the SDK instead:',
    '',
    '```sh',
    './scripts/link ../go-sdk',
    './scripts/run --help',
    '```',
  ],
  [ReadmeSectionKind.fileUploads]: [
    '## Passing files',
    '',
    'A parameter that is a file takes a path, which needs no `@` before it:',
    '',
    '```sh',
    '{{binary}} <resource> <command> --file path/to/file',
    '```',
    '',
    'The path `-` is standard input.',
    '',
    'To send the content of a file as the value of any other parameter, write `@` before its path. This also',
    'works inside an object:',
    '',
    '```sh',
    '{{binary}} <resource> <command> --text @message.txt',
    '{{binary}} <resource> <command> --message \'{text: "@message.txt"}\'',
    '```',
    '',
    'To send a text that starts with `@`, write `\\@`:',
    '',
    '```sh',
    "{{binary}} <resource> <command> --username '\\@ada'",
    '```',
    '',
    'Only a value typed on the command line can name a file. In piped data, `@` is an ordinary character.',
  ],
  [ReadmeSectionKind.fileEncoding]: [
    '### Explicit encoding',
    '',
    'With `@`, a text file is sent as text, and any other file as base64. To choose, use `@file://` for text or',
    '`@data://` for base64:',
    '',
    '```sh',
    '{{binary}} <resource> <command> --text @file://message.txt',
    '{{binary}} <resource> <command> --image @data://photo.png',
    '```',
  ],
  [ReadmeSectionKind.sdkLinking]: [
    '## Linking another version of the Go SDK',
    '',
    'The CLI calls the API with the Go SDK `{{sdk}}`. To build it with a local copy, a branch or another version:',
    '',
    '```sh',
    './scripts/link ../go-sdk',
    './scripts/link {{sdk}}@main',
    '```',
    '',
    'To go back to the version in `go.mod`, run `./scripts/unlink`.',
  ],
  [ReadmeSectionKind.contributing]: [
    '## Contributing',
    '',
    'See [the contributing documentation](./CONTRIBUTING.md).',
  ],
};

/**
 * Writes `CONTRIBUTING.md` for a CLI. UNCONFIRMED: the prose is stainlex's own, and it names only what the
 * repository has.
 *
 * @param clientName - the client's name, for the title.
 * @returns the file's text.
 */
export const renderCliContributingGuide = (clientName: string): string =>
  [
    `# Contributing to the ${clientName} CLI`,
    '',
    '## Setting up',
    '',
    'Install Go, clone the repository, then run the bootstrap script from its root:',
    '',
    '```sh',
    './scripts/bootstrap',
    '```',
    '',
    'Until the Go SDK is published, run `./scripts/link <path to the Go SDK>` instead.',
    '',
    '## Scripts',
    '',
    'Run these from the repository root:',
    '',
    '- `./scripts/bootstrap` tidies the module and installs its dependencies.',
    '- `./scripts/build` builds the program.',
    '- `./scripts/run` runs the program with the arguments you give it.',
    '- `./scripts/format` formats the code with `gofmt -s -w .`.',
    '- `./scripts/lint` builds every package and checks that every test compiles.',
    '- `./scripts/mock` starts the mock server on its own.',
    '- `./scripts/test` runs the tests against a mock server, starting one if `TEST_API_BASE_URL` is not set.',
    '- `./scripts/link` builds with another version of the Go SDK, and `./scripts/unlink` undoes it.',
    '',
    '## Adding your own code',
    '',
    'Most of this repository is generated from the API description. Put new code in files of your own, and keep changes to generated files small: a regeneration merges them with what it writes.',
    '',
  ].join('\n');
