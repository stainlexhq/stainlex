/**
 * The functions of `cmd.go` every command's handler calls (M10 task 806; design §3.2 and §3.5).
 *
 * @remarks
 * They read the global flags from the root command: a command's own flag of the same name hides the global
 * one from the command itself (ruling R46). `DisplayOptions` is the fixed runtime's (task 799).
 */
export const commandHelperLines: readonly string[] = [
  "// takeArguments sets the first unset flag of names to the command's argument, so an ID needs no flag,",
  '// and refuses any argument left over.',
  'func takeArguments(cmd *cli.Command, names ...string) error {',
  '\targuments := cmd.Args().Slice()',
  '\tindex := slices.IndexFunc(names, func(name string) bool { return !cmd.IsSet(name) })',
  '\tif index >= 0 && len(arguments) > 0 {',
  '\t\tif err := cmd.Set(names[index], arguments[0]); err != nil {',
  '\t\t\treturn fmt.Errorf("invalid value %q for --%s: %w", arguments[0], names[index], err)',
  '\t\t}',
  '\t\targuments = arguments[1:]',
  '\t}',
  '\tif len(arguments) > 0 {',
  '\t\treturn fmt.Errorf("unexpected arguments: %q", arguments)',
  '\t}',
  '\treturn nil',
  '}',
  '',
  '// newDisplayOptions reads how to print a response from the global flags. defaultFormat and',
  "// defaultTransform are the command's own, used when the flag is not given and they are not empty.",
  'func newDisplayOptions(cmd *cli.Command, defaultFormat string, defaultTransform string) DisplayOptions {',
  '\troot := cmd.Root()',
  '\tdisplay := DisplayOptions{',
  '\t\tFormat:           root.String("format"),',
  '\t\tIsFormatExplicit: root.IsSet("format"),',
  '\t\tOutput:           os.Stdout,',
  '\t\tRawOutput:        root.Bool("raw-output"),',
  '\t\tTransform:        root.String("transform"),',
  '\t}',
  '\tif defaultFormat != "" && !display.IsFormatExplicit {',
  '\t\tdisplay.Format = defaultFormat',
  '\t}',
  '\tif defaultTransform != "" && !root.IsSet("transform") {',
  '\t\tdisplay.Transform = defaultTransform',
  '\t}',
  '\treturn display',
  '}',
];
