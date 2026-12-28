import { readFileSync } from 'node:fs';

import type { IOutputFile } from '@stainlex/writer-kit';

import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';

/** The fixed runtime, and its debug middleware, whose `Credentials` the generated `cmd.go` fills. */
const runtimeDirectory = new URL('../../runtime/', import.meta.url);
const debugMiddlewarePath = 'internal/debugmiddleware/debug_middleware.go';

/** The action of every stubbed command, which fails as `STUB_FAILURE` asks. */
const failFunctionStub = `func fail(context.Context, *cli.Command) error {
	address := os.Getenv("STUB_URL")
	switch os.Getenv("STUB_FAILURE") {
	case "exit":
		return cli.Exit("custom", 7)
	case "dial":
		return fmt.Errorf("call failed: %w", &url.Error{Op: "Get", URL: address, Err: io.ErrUnexpectedEOF})
	}
	request, err := http.NewRequest("GET", address, nil)
	if err != nil {
		return err
	}
	body, isSet := os.LookupEnv("STUB_BODY")
	if !isSet {
		body = "{\\"message\\":\\"missing\\"}"
	}
	return sdk.NewError(request, 404, body)
}
`;

/**
 * The names of package `cmd`'s fixed runtime that the generated files use (M10 task 799), and one
 * variable per command (task 806). Every command fails as `STUB_FAILURE` asks: with an API error by
 * default, its body `STUB_BODY` when that is set, with an exit code (`exit`), or with a request that got
 * no answer (`dial`).
 */
const toCommandStub = ({ identity, tree }: ICliWriteContext): string => {
  const leaves = [...tree.clientCommands, ...tree.groups.flatMap((group) => group.leaves)];
  const variables = leaves.map(
    ({ goVariable, name }) => `\t${goVariable} = cli.Command{Name: "${name}", Action: fail}`,
  );
  return `package cmd

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"

	"github.com/tidwall/gjson"
	"github.com/urfave/cli/v3"
	sdk "${identity.sdkModulePath}"
)

var OutputFormats = []string{"auto", "json"}

type DisplayOptions struct {
	Format           string
	IsFormatExplicit bool
	Output           io.Writer
	RawOutput        bool
	Transform        string
}

func ShowJSON(result gjson.Result, options DisplayOptions) error {
	_, err := fmt.Fprintln(options.Output, options.Format, options.IsFormatExplicit, result.Raw)
	return err
}

func ShowText(output io.Writer, text string) error {
	_, err := fmt.Fprintln(output, text)
	return err
}

func ShowSentText(output io.Writer, body []byte) error {
	_, err := fmt.Fprintf(output, "sent %s\\n", body)
	return err
}

func ValidateBaseURL(value, source string) error {
	if address, err := url.Parse(value); err != nil || address.Scheme == "" {
		return fmt.Errorf("%s is missing a scheme", source)
	}
	return nil
}

func FindUnknownCommand(*cli.Command) error { return nil }

${failFunctionStub}
var (
${variables.join('\n')}
)
`;
};

/** The SDK's API error, its body on its response (`readAPIError` of the Go target's `requestconfig`). */
const toSdkStub = (packageName: string): string => `package ${packageName}

import (
	"io"
	"net/http"
	"strings"
)

type Error struct {
	StatusCode int
	Request    *http.Request
	Response   *http.Response
}

func (e *Error) Error() string { return "an API error" }

func NewError(request *http.Request, status int, body string) error {
	return &Error{status, request, &http.Response{Body: io.NopCloser(strings.NewReader(body))}}
}
`;

/**
 * The SDK's `option` package with the functions a generated file calls: every option takes a text, and an
 * environment nothing.
 *
 * @param clientOptions - the generated `clientoptions.go`.
 */
const toOptionStub = (clientOptions: string): string => {
  const names = [...clientOptions.matchAll(/option\.(With\w+)\(/gu)].map(([, name = '']) => name);
  const functions = names.map((name) => {
    const parameter = name.startsWith('WithEnvironment') ? '' : 'string';
    return `func ${name}(${parameter}) RequestOption { return nil }`;
  });
  return `package option\n\ntype RequestOption func()\n\n${functions.join('\n\n')}\n`;
};

/**
 * Lists what the generated `cmd.go`, `main.go` and `version.go` need to compile before the writer is
 * assembled (M10 task 816): the runtime's debug middleware, stubs of the rest of it and of the SDK, and a
 * `go.mod`.
 *
 * @param context - what the CLI is written from.
 * @param clientOptions - the generated `clientoptions.go`, whose option functions the SDK must have.
 * @returns the files.
 */
export function listStubFiles(context: ICliWriteContext, clientOptions: string): IOutputFile[] {
  const { goVersion, modulePath, sdkModulePath, sdkPackageName, sdkVersion } = context.identity;
  return [
    { path: 'pkg/cmd/stub.go', content: toCommandStub(context) },
    {
      path: 'internal/autocomplete/stub.go',
      content: `package autocomplete

import (
	"context"
	"fmt"

	"github.com/urfave/cli/v3"
)

func Complete(_ context.Context, cmd *cli.Command) error {
	fmt.Println(cmd.Args().Slice())
	return nil
}

func PrintScript(context.Context, *cli.Command) error { return nil }
`,
    },
    {
      path: debugMiddlewarePath,
      content: readFileSync(new URL(debugMiddlewarePath, runtimeDirectory), 'utf8'),
    },
    { path: 'sdk/sdk.go', content: toSdkStub(sdkPackageName) },
    { path: 'sdk/option/option.go', content: toOptionStub(clientOptions) },
    { path: 'sdk/go.mod', content: `module ${sdkModulePath}\n\ngo 1.22\n` },
    {
      path: 'go.mod',
      content: `module ${modulePath}

go ${goVersion}

require (
	github.com/tidwall/gjson v1.18.0
	github.com/urfave/cli-docs/v3 v3.1.0
	github.com/urfave/cli/v3 v3.6.2
	${sdkModulePath} ${sdkVersion}
)

replace ${sdkModulePath} => ./sdk
`,
    },
  ];
}
