import { GoSurface } from '@stainlex/target-go/naming';

/**
 * The name `main.go` imports the Go SDK by, whatever its package is called: a package can be named like
 * anything the file declares or uses (`app`, `err`, `error`), so its own name is never written.
 */
export const sdkImportName = 'sdk';

/**
 * How each Go surface gives an API error's body as sent: v2's error has `RawJSON`, and v1's has it on
 * `JSON` only (`runtime/v1/internal/apierror/apierror.go`, `runtime/v2/internal/apierror/apierror.go`
 * of the Go target).
 */
export const errorBodyExpressions: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: 'apiErr.JSON.RawJSON()',
  [GoSurface.v2]: 'apiErr.RawJSON()',
};

/**
 * Writes `run`: it checks the base URL of the environment, runs the root command and gives the exit code
 * (M10 design §3.6, appendix A.1 and A.2). The library's own messages are kept back until the run has
 * failed, so an API error is printed alone.
 *
 * @param baseUrlVariable - the Go literal of the environment variable the SDK reads its base URL from.
 * @returns the function's lines.
 */
export const toRunFunctionLines = (baseUrlVariable: string): string[] => [
  '// run runs the command args name, and returns the exit code.',
  'func run(args []string) int {',
  '\tapp := cmd.Command',
  '\tif len(args) > 1 && args[1] == "__complete" {',
  '\t\t// The words to complete are not flags of this run.',
  '\t\tskipFlagParsing(app)',
  `\t} else if baseURL, ok := os.LookupEnv(${baseUrlVariable}); ok {`,
  `\t\tif err := cmd.ValidateBaseURL(baseURL, ${baseUrlVariable}); err != nil {`,
  '\t\t\tfmt.Fprintln(os.Stderr, err)',
  '\t\t\treturn 1',
  '\t\t}',
  '\t}',
  '',
  '\tvar messages bytes.Buffer',
  '\tapp.ErrWriter = &messages',
  '\t// Without a handler of its own, the library exits before the error is printed here.',
  '\tapp.ExitErrHandler = func(context.Context, *cli.Command, error) {}',
  '\terr := app.Run(context.Background(), args)',
  '\tif err == nil {',
  '\t\tos.Stderr.Write(messages.Bytes())',
  '\t\treturn 0',
  '\t}',
  '\tprintError(app, err, messages.Bytes())',
  '\tvar exitErr cli.ExitCoder',
  '\tif errors.As(err, &exitErr) {',
  '\t\treturn exitErr.ExitCode()',
  '\t}',
  '\treturn 1',
  '}',
];

/** The function that keeps completion's words from being read as flags (appendix A.2). */
export const skipFlagParsingLines: readonly string[] = [
  '// skipFlagParsing makes a command and every command under it take flags as arguments.',
  'func skipFlagParsing(command *cli.Command) {',
  '\tcommand.SkipFlagParsing = true',
  '\tfor _, child := range command.Commands {',
  '\t\tskipFlagParsing(child)',
  '\t}',
  '}',
];

/**
 * Writes the functions that print what failed to stderr (M10 design §3.6, appendix A.1). What the API may have
 * written goes through the runtime's `ShowText`, so it cannot control the terminal.
 *
 * @param errorBody - the Go expression of an API error's body, as its surface gives it.
 * @returns the functions' lines.
 */
export const toErrorFunctionLines = (errorBody: string): string[] => [
  "// printError prints an API error's request, status and body; else the usage message the run left, or",
  '// the error itself.',
  'func printError(app *cli.Command, err error, usage []byte) {',
  `\tvar apiErr *${sdkImportName}.Error`,
  '\tswitch {',
  '\tcase errors.As(err, &apiErr):',
  '\t\tprintAPIError(app, apiErr)',
  '\tcase len(usage) > 0:',
  '\t\tos.Stderr.Write(usage)',
  '\tcase err.Error() != "":',
  '\t\tcmd.ShowText(os.Stderr, cmd.RedactError(err))',
  '\t}',
  '}',
  '',
  '// printAPIError prints the body as --format-error and --transform-error ask, or as sent when it is',
  '// not JSON.',
  `func printAPIError(app *cli.Command, apiErr *${sdkImportName}.Error) {`,
  '\tstatus := apiErr.StatusCode',
  '\tfmt.Fprintf(os.Stderr, "%s %q: %d %s\\n", apiErr.Request.Method, cmd.RedactURL(apiErr.Request.URL), status, http.StatusText(status))',
  `\tbody := ${errorBody}`,
  '\tif !gjson.Valid(body) {',
  '\t\tif body != "" {',
  '\t\t\tcmd.ShowText(os.Stderr, body)',
  '\t\t}',
  '\t\treturn',
  '\t}',
  '\tif err := cmd.ShowJSON(gjson.Parse(body), cmd.DisplayOptions{',
  '\t\tFormat:           strings.ToLower(app.String("format-error")),',
  '\t\tIsFormatExplicit: app.IsSet("format-error"),',
  '\t\tOutput:           os.Stderr,',
  '\t\tTransform:        app.String("transform-error"),',
  '\t}); err != nil {',
  '\t\tfmt.Fprintln(os.Stderr, err)',
  '\t}',
  '}',
];
