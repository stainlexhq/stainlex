import { toGoStringLiteral } from '@stainlex/target-go/naming';

/** The check of `--format` and `--format-error`. */
export const formatValidatorLines: readonly string[] = [
  '// validateFormat refuses a format that is not one of OutputFormats.',
  'func validateFormat(format string) error {',
  '\tif !slices.Contains(OutputFormats, format) {',
  '\t\treturn fmt.Errorf("format %q is not one of: %s", format, strings.Join(OutputFormats, ", "))',
  '\t}',
  '\treturn nil',
  '}',
];

/** The hidden command that writes the man page (M10 design §3.8, appendix A.8). */
export const manpageCommandLines: readonly string[] = [
  '{',
  '\tName:            "@manpages",',
  '\tUsage:           "Write the man page to man1/ in a directory",',
  '\tHidden:          true,',
  '\tHideHelpCommand: true,',
  '\tAction:          generateManpages,',
  '\tFlags: []cli.Flag{',
  '\t\t&cli.StringFlag{',
  '\t\t\tName:    "output",',
  '\t\t\tAliases: []string{"o"},',
  '\t\t\tUsage:   "The directory to write man1/ in",',
  '\t\t\tValue:   ".",',
  '\t\t},',
  '\t\t&cli.BoolFlag{',
  '\t\t\tName:  "gzip",',
  '\t\t\tUsage: "Write the page compressed, as .1.gz",',
  '\t\t},',
  '\t\t&cli.BoolFlag{',
  '\t\t\tName:  "text",',
  '\t\t\tUsage: "Write the page as text, as .1 (the default without --gzip)",',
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
 * Writes the function behind `@manpages`: `man1/<binary>.1` in the directory of `--output`, and
 * `.1.gz` beside or instead of it under `--gzip` (M10 design §3.8).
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
  '\tif cmd.Bool("text") || !cmd.Bool("gzip") {',
  '\t\tif err := os.WriteFile(path, []byte(page), 0o644); err != nil {',
  '\t\t\treturn err',
  '\t\t}',
  '\t}',
  '\tif !cmd.Bool("gzip") {',
  '\t\treturn nil',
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
