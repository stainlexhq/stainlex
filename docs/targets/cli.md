---
title: Generate a CLI for your API
description: "Turn an OpenAPI spec into a command-line tool: set up a project, build the CLI, call your API, and set formats, credentials, completion and releases."
---

# Generate a CLI for your API

Stainlex reads an OpenAPI spec and writes a command-line tool for the API: a Go program with one command for each method. It calls the API through a Go SDK, which stainlex writes too.

## From a spec to a first call

You need:

- [Node](https://nodejs.org) 24.18 or later, to run stainlex 0.4 or later
- [Go](https://go.dev/dl/) 1.24.4 or later, to build the CLI
- a POSIX shell. On Windows, use Git Bash.

### 1. Write the spec

Make a folder, and save this file in it as `openapi.yml`. If you have a spec of your own, use that, and read your own names below.

```yaml
openapi: 3.1.0
info: { title: Bookshop, version: 1.0.0 }
servers:
  - url: https://api.bookshop.example
security:
  - bearerAuth: []
paths:
  /books:
    get:
      summary: List the books
      parameters:
        - { name: cursor, in: query, schema: { type: string } }
      responses:
        '200':
          description: One page of books
          content:
            application/json:
              schema:
                type: object
                properties:
                  data: { type: array, items: { $ref: '#/components/schemas/Book' } }
                  next_cursor: { type: string }
    post:
      summary: Add a book
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [title]
              properties:
                title: { type: string, description: The title on the cover }
                price: { type: number }
      responses:
        '200':
          description: The new book
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Book' }
components:
  securitySchemes:
    bearerAuth: { type: http, scheme: bearer }
  schemas:
    Book:
      type: object
      properties:
        id: { type: string, examples: [b1] }
        title: { type: string, examples: [Dune] }
        price: { type: number, examples: [9.5] }
```

### 2. Set up the project

```sh
npx @stainlex/cli init --org Bookshop --target go --target cli
```

This writes `stainlex.yml`, the config, and `.stainlex/workspace.json`, which says where each target is written. The Go module paths in it are guesses, and a note names each one. They are good enough to build with. Before you publish, [name your repository](../cli/guides/release-a-cli.md).

In `stainlex.yml`, name the program. Keep the other keys of `cli`:

```yaml
targets:
  cli:
    binary_name: bookshop
```

Without `binary_name`, the program is named like the repository, or `<Go package>-cli` when you have not named one.

### 3. Build

```sh
npx @stainlex/cli build
```

The Go SDK is now in `sdks/go`, and the CLI in `sdks/cli`. The CLI's `go.mod` names a Go SDK that you have not published, so link it to your copy. Then build the program:

```sh
(cd sdks/cli && ./scripts/link ../go)
go build -C sdks/cli -o ../../bin/ ./cmd/bookshop
./bin/bookshop --help
```

Do both again after each `stainlex build`, which writes `sdks/cli` anew. Keep the program out of `sdks/cli`: a build deletes a program of that name there, and stops when it finds any other file that it did not write.

### 4. Call the API

The example API does not exist, so start a mock of it in a second terminal, in the same folder:

```sh
npx --yes @stoplight/prism-cli mock openapi.yml
```

Then, in the first terminal:

```sh
export BOOKSHOP_BASE_URL=http://127.0.0.1:4010
export BOOKSHOP_BEARER_AUTH=my-token
./bin/bookshop books create --title Dune --price 9.50
```

```json
{
  "id": "b1",
  "title": "Dune",
  "price": 9.5
}
```

To call the real API, leave out `BOOKSHOP_BASE_URL`. The CLI then uses the server in your spec.

`books list` asks for page after page until the API says there is no more. The mock never says so, so give it an end:

```sh
./bin/bookshop books list --max-items 1
```

## Write a command

```text
bookshop [global flags] <resource> <command> [flags]
```

The examples from here on are for a bigger Bookshop API, whose books have tags, an author and a cover. They assume that `bookshop` is in your `PATH`.

- A resource inside another one is joined to it with a colon: `bookshop books:covers create`.
- The first parameter in the path can be written without its flag: `bookshop books retrieve b1` is `bookshop books retrieve --book-id b1`.
- `--help` works after the program, a resource and a command. It marks the flags a command requires, and what the spec calls deprecated. It lists the values of a flag that takes only some, as `(one of: open, paid)`: the first ten, and how many more there are. Completion offers them all.
- A value that is not in that list is sent all the same, because the API may have added it after you built the CLI. A warning on standard error names the flag and the values the spec lists. The fields of a piped body may go without this check.

### Lists and objects

Repeat the flag of a list. Give an object field by field, or whole, as YAML or JSON:

```sh
bookshop books create --title Dune --tags sf --tags classic --author.name Frank --author.country US
bookshop books create --title Dune --author '{name: Frank, country: US}'
```

### Data from another program

A command also reads its parameters from standard input, as YAML or JSON:

```sh
echo '{"title": "1984", "price": 9.50}' | bookshop books create --price 12.10
```

This sends the price 12.10, because a flag wins over piped data. A field that the command does not know is sent too, with a note on standard error.

The CLI does not change your data on the way:

- A number is sent with the digits you wrote: `9.50` stays `9.50`.
- Piped data keeps its type: `"1984"` in quotes stays a text.
- A value of the wrong type is an error that names the flag, and nothing is sent.

Some programs, such as a CI runner, start a command with a standard input that is open but never used. A command waits one second for data to begin, and then reads it to its end, however slowly it comes. When nothing comes:

- A command that only reads (`GET` or `HEAD`) and has its required flags runs without piped data, with a note on standard error.
- Any other command keeps waiting, and says so on standard error, because without the data it could send an incomplete change. To run it without data, give it an empty input:

| Shell | Command |
|---|---|
| bash, zsh | `bookshop books delete b1 < /dev/null` |
| PowerShell | `$null \| bookshop books delete b1` |

### Files

A parameter that is a file takes a path. `@` before it is allowed, and `-` is standard input:

```sh
bookshop books:covers create b1 --file cover.png
bookshop books:covers create b1 --file @cover.png
cat cover.png | bookshop books:covers create b1 --file -
```

A command that uploads a file as `multipart/form-data` needs version 2 of the Go SDK, because version 1 refuses the method. `stainlex init` sets it for a new Go SDK. For an older config, set it in `stainlex.yml`; code that uses the Go SDK then has to change:

```yaml
targets:
  go:
    options:
      enable_v2: true
```

Any other parameter takes the content of a file with `@`:

| You write | What is sent |
|---|---|
| `--title @title.txt` | The content: a text file as text, any other file as base64 |
| `--title @file://title.txt` | The content as text |
| `--title @data://title.txt` | The content as base64 |
| `--title '\@home'` | The text `@home` |

Only a value typed on the command line can name a file. In piped data `@title.txt` is a plain text, so data from elsewhere cannot make the CLI read your files.

A command that downloads a file saves it with `--output`, or `-o`. Without it, the file goes to standard output when that is a pipe or a file:

```sh
bookshop books:covers retrieve b1 -o cover.png
```

## Read the result

`--format` says how to print a response, and `--format-error` how to print an error:

| Format | What it prints |
|---|---|
| `auto` | The same as `json`. This is the default. |
| `json` | JSON on several lines |
| `jsonl` | JSON on one line |
| `yaml` | YAML |
| `pretty` | A layout for reading |
| `raw` | The response as the API sent it |
| `explore` | A viewer to browse the response in. It needs a terminal, and prints JSON elsewhere. |

A list prints one item after another, from every page. With `raw` it prints only the first page, whole. `--max-items` stops it early. In a terminal, a list longer than the screen opens in `less`, or in the program that `PAGER` names.

`--transform` picks a part of the response with a [GJSON path](https://github.com/tidwall/gjson/blob/master/SYNTAX.md). On a list, it applies to each item. `-r` prints a text without its quotes:

```sh
bookshop -r --transform title books list
```

Errors go to standard error. `--transform-error` picks a part of one:

```sh
bookshop --transform-error error.message books retrieve missing
```

```text
GET "https://api.bookshop.example/books/missing": 404 Not Found
"no such book"
```

| Exit code | Meaning |
|---|---|
| 0 | The command worked |
| 1 | The API answered with an error, or could not be reached, or a flag is wrong or missing |
| 3 | There is no such command |

`--debug` logs each request and response to standard error, without credentials. `NO_COLOR=1` turns colors off.

## Credentials

Each option of the API's client is a global flag, and an environment variable when `read_env` names one in `stainlex.yml`:

```yaml
client_settings:
  opts:
    bearer_auth:
      type: string
      read_env: BOOKSHOP_BEARER_AUTH
      auth: { security_scheme: bearerAuth, role: value }
```

Here `--bearer-auth` and `BOOKSHOP_BEARER_AUTH` set the same token. The flag wins. Prefer the variable: a flag stays in the history of your shell.

The base URL works in the same way, with `--base-url` and `BOOKSHOP_BASE_URL`.

## Completion and the man page

The CLI prints its own completion script. It completes commands, flags, file names and the values of a flag that takes only some. For bash, add this line to `~/.bashrc`:

```sh
source <(bookshop @completion bash)
```

`zsh`, `fish` and `pwsh` have a script too. The release packages install the scripts of bash, zsh and fish, and the man page.

`bookshop @manpages` writes the man page to `man/man1/bookshop.1.gz`. With `--text` it writes `bookshop.1`, which is not compressed. `-o` names another folder than `man`.

## Settings

All of these are optional, but a release needs `production_repo`:

| Key in `targets.cli` | What it sets |
|---|---|
| `production_repo` | The CLI's repository, `owner/name`. It also gives the Go module path. |
| `binary_name` | The program's name. After a change, delete `sdks/cli` before you build. |
| `default_format` | The format when `--format` is not given |
| `default_json_get_format` | The same, for a `GET` that answers with JSON |
| `default_error_format` | The format when `--format-error` is not given |
| `options.go_module_path_override` | Another Go module path |
| `options.go_sdk_version` | The version of the Go SDK that the CLI requires |
| `options.go_language_version` | The Go version in `go.mod`, 1.24.4 or later |
| `publish.homebrew.tap_repo` | The Homebrew tap to publish to |

One command can have settings of its own:

```yaml
resources:
  books:
    methods:
      list:
        endpoint: get /books
        cli:
          format: jsonl # the format when --format is not given
          filter: title # the path when --transform is not given
      create:
        endpoint: post /books
        cli:
          enabled: false # no command
```

## Your own code

A plain `stainlex build` replaces the files in `sdks/cli`, with your changes to them. To keep your changes, let stainlex commit into a clone of the CLI's repository, with [`stainlex build --integrate`](../cli/commands/build.md). It writes on the `generated` branch and merges that into yours, and it needs a clone of the Go SDK's repository beside it.

Before a merge lands, stainlex compiles the CLI against the Go SDK as it is in your repository. So your CLI code can call a method that you added to the Go SDK yourself. When the merged CLI does not compile, the build opens a review instead of landing it. While the Go SDK itself waits for such a review, the CLI is compiled against the generated Go SDK, without your additions.

Put new code in files of your own, and keep changes to generated files small. Then a later build has less to merge.

## Release it

Stainlex writes the release files into the CLI's repository: a GoReleaser config and the GitHub workflows. [Release a CLI](../cli/guides/release-a-cli.md) sets up the repositories, the secrets and the first release. A release holds programs for macOS, Linux and Windows, and Linux packages. A Homebrew cask and signing for macOS are optional.

## Known limits

- **No flags** for retries, the timeout, extra headers or an idempotency key. There is no command for a request that the spec does not describe.
- **Methods that get no command:** webhooks, WebSockets, methods with cookie parameters, and request bodies of an unsupported type. A method that the Go SDK cannot have, the CLI cannot have either. If the Go target refuses one, set `targets.go.options.enable_v2: true`, which takes more shapes, or build with `--skip-unsupported`. The [support matrix](support-matrix.md) lists every shape.
- **`--target cli` alone** needs a Go SDK that an earlier build wrote. When that SDK is older than your config, the check fails to compile: build both, with `--target go --target cli`. With `--integrate`, build both targets in one run.
- **`stainlex diff` and `stainlex adopt`** do not compare the commands of two versions. `diff` says so in a warning, and compares the Go SDK. `adopt` cannot take over an existing CLI repository.
- **Streaming** prints one event per line, as JSON, whatever `--format` says.
