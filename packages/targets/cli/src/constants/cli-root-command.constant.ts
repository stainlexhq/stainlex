import { toGoStringLiteral } from '@stainlex/target-go/naming';

import type { ICliCredentialNames } from '../interfaces/i-cli-credential-names.js';

/** The check of `--format` and `--format-error`. */
export const formatValidatorLines: readonly string[] = [
  '// validateFormat refuses a format that is not one of OutputFormats, in any case.',
  'func validateFormat(format string) error {',
  '\tif !slices.Contains(OutputFormats, strings.ToLower(format)) {',
  '\t\treturn fmt.Errorf("format %q is not one of: %s", format, strings.Join(OutputFormats, ", "))',
  '\t}',
  '\treturn nil',
  '}',
];

/**
 * Writes the one list of the names credentials travel under, which the debug log and the error
 * messages are both given (ruling R45).
 *
 * @param names - the names.
 * @returns the variable's lines.
 */
export const toCredentialLines = ({ headers, queryParams }: ICliCredentialNames): string[] => [
  '// credentials names what the debug log and the error messages leave the values of out.',
  'var credentials = debugmiddleware.Credentials{',
  `\tHeaders:     []string{${headers.map(toGoStringLiteral).join(', ')}},`,
  `\tQueryParams: []string{${queryParams.map(toGoStringLiteral).join(', ')}},`,
  '}',
];

/** The functions that keep credentials out of what `main.go` prints (ruling R45). */
export const redactionLines: readonly string[] = [
  '// RedactURL returns an address without its user, its password or the value of a query parameter that',
  '// holds a credential; the rest stays as sent.',
  'func RedactURL(address *url.URL) string {',
  '\tredacted := *address',
  '\tif redacted.User != nil {',
  '\t\tredacted.User = url.User(redactedValue)',
  '\t}',
  '\tparameters := strings.Split(redacted.RawQuery, "&")',
  '\tfor index, parameter := range parameters {',
  '\t\tescaped, _, hasValue := strings.Cut(parameter, "=")',
  '\t\tname, err := url.QueryUnescape(escaped)',
  '\t\tif err != nil {',
  '\t\t\tname = escaped',
  '\t\t}',
  '\t\tif hasValue && slices.Contains(credentials.QueryParams, name) {',
  '\t\t\tparameters[index] = escaped + "=" + redactedValue',
  '\t\t}',
  '\t}',
  '\tredacted.RawQuery = strings.Join(parameters, "&")',
  '\treturn redacted.String()',
  '}',
  '',
  "// RedactError returns an error's message with the address of a request that failed redacted, as",
  '// [RedactURL] does, and with the flags in place of the options the Go SDK names.',
  'func RedactError(err error) string {',
  '\tmessage := clientFlagNames.Replace(err.Error())',
  '\tvar requestErr *url.Error',
  '\tif !errors.As(err, &requestErr) || requestErr.URL == "" {',
  '\t\treturn message',
  '\t}',
  '\tredacted := redactedValue',
  '\tif address, parseErr := url.Parse(requestErr.URL); parseErr == nil {',
  '\t\tredacted = RedactURL(address)',
  '\t}',
  '\treturn strings.ReplaceAll(message, requestErr.URL, redacted)',
  '}',
  '',
  '// redactedValue stands for a credential.',
  'const redactedValue = "REDACTED"',
];

/** The hidden command that writes the man page (M10 design §3.8, appendix A.8). */
export const manpageCommandLines: readonly string[] = [
  '{',
  '\tName:            "@manpages",',
  '\tUsage:           "Write the man page, compressed unless --text is given",',
  '\tHidden:          true,',
  '\tHideHelpCommand: true,',
  '\tAction:          generateManpages,',
  '\tFlags: []cli.Flag{',
  '\t\t&cli.StringFlag{',
  '\t\t\tName:    "output",',
  '\t\t\tAliases: []string{"o"},',
  '\t\t\tUsage:   "The directory to write man1/ in",',
  '\t\t\tValue:   "man",',
  '\t\t},',
  '\t\t&cli.BoolFlag{',
  '\t\t\tName:  "gzip",',
  '\t\t\tUsage: "Write the page compressed, as .1.gz (the default without --text)",',
  '\t\t},',
  '\t\t&cli.BoolFlag{',
  '\t\t\tName:  "text",',
  '\t\t\tUsage: "Write the page as text, as .1",',
  '\t\t},',
  '\t},',
  '},',
];

/** The hidden commands behind shell completion (M10 design §3.8, appendix A.8). */
export const completionCommandLines: readonly string[] = [
  '{',
  '\tName:            "__complete",',
  '\tHidden:          true,',
  '\tHideHelpCommand: true,',
  '\tAction:          autocomplete.Complete,',
  '},',
  '{',
  '\tName:            "@completion",',
  '\tUsage:           "Print the completion script of a shell: bash, zsh, fish or pwsh",',
  '\tArgsUsage:       "<shell>",',
  '\tHidden:          true,',
  '\tHideHelpCommand: true,',
  '\tAction:          autocomplete.PrintScript,',
  '},',
];

/**
 * Writes the function behind `@manpages`: `man1/<binary>.1.gz` in the directory of `--output`, `man` by
 * default, which is what the release packages (D207, M10 design §3.8); `--text` writes `.1` instead, and
 * both flags write both.
 *
 * @param binaryName - the binary's name.
 * @returns the function's lines.
 */
export const toManpageFunctionLines = (binaryName: string): string[] => [
  "// generateManpages writes the CLI's man page, from its commands alone.",
  'func generateManpages(_ context.Context, cmd *cli.Command) error {',
  '\tpage, err := docs.ToManWithSection(Command, 1)',
  '\tif err != nil {',
  '\t\treturn err',
  '\t}',
  '\tdirectory := filepath.Join(cmd.String("output"), "man1")',
  '\tif err := os.MkdirAll(directory, 0o755); err != nil {',
  '\t\treturn err',
  '\t}',
  `\tpath := filepath.Join(directory, ${toGoStringLiteral(`${binaryName}.1`)})`,
  '\tif cmd.Bool("text") {',
  '\t\tif err := os.WriteFile(path, []byte(page), 0o644); err != nil {',
  '\t\t\treturn err',
  '\t\t}',
  '\t\tif !cmd.Bool("gzip") {',
  '\t\t\treturn nil',
  '\t\t}',
  '\t}',
  '\treturn writeCompressed(path+".gz", page)',
  '}',
  '',
  '// writeCompressed writes text to a gzip file, with no time in it.',
  'func writeCompressed(path string, text string) error {',
  '\tfile, err := os.Create(path)',
  '\tif err != nil {',
  '\t\treturn err',
  '\t}',
  '\tdefer file.Close()',
  '\twriter := gzip.NewWriter(file)',
  '\tif _, err := writer.Write([]byte(text)); err != nil {',
  '\t\treturn err',
  '\t}',
  '\tif err := writer.Close(); err != nil {',
  '\t\treturn err',
  '\t}',
  '\treturn file.Close()',
  '}',
];
