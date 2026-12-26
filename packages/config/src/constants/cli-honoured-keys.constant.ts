/**
 * The CLI target's keys stainlex honours (F30, F39), spread into `honouredKeys`: what names the CLI and its Go
 * module, the output formats, what its release publishes, and what a method says about its command.
 * `targets.cli.readme_title` is not one: the CLI's README does not read it yet.
 */
export const cliHonouredKeys: readonly string[] = [
  'targets.cli.binary_name',
  'targets.cli.default_format',
  'targets.cli.default_json_get_format',
  'targets.cli.default_error_format',
  'targets.cli.options.go_module_path_override',
  'targets.cli.options.go_sdk_package',
  'targets.cli.options.go_sdk_version',
  'targets.cli.options.go_language_version',
  'targets.cli.publish.release_environment',
  'targets.cli.publish.macos',
  'targets.cli.publish.homebrew.tap_repo',
  'targets.cli.publish.homebrew.homepage',
  'targets.cli.publish.homebrew.description',
  'resources.*.methods.*.cli.enabled',
  'resources.*.methods.*.cli.filter',
  'resources.*.methods.*.cli.format',
];
