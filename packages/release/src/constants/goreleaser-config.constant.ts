import type { ICliHomebrewModel } from '@stainlex/sdk-model';

import type { IGoreleaserConfigRequest } from '../interfaces/i-goreleaser-config-request.js';

/** Where the GoReleaser config is written: the name GoReleaser looks for (goreleaser.com). */
export const goreleaserConfigPath = '.goreleaser.yml';

/** The secret that lets the release push the cask to the Homebrew tap, another repository (F39's table). */
export const homebrewTapTokenVariable = 'HOMEBREW_TAP_GITHUB_TOKEN';

/** The secret that holds the signing certificate, and turns signing on when it is set (D207). */
export const macosCertificateVariable = 'MACOS_SIGN_P12';

/** The secrets that sign and notarise the macOS binaries (F39's table). */
export const macosSecretVariables: readonly string[] = [
  macosCertificateVariable,
  'MACOS_SIGN_PASSWORD',
  'MACOS_NOTARY_KEY',
  'MACOS_NOTARY_KEY_ID',
  'MACOS_NOTARY_ISSUER_ID',
];

/** The processors a program is built for on each system, as GoReleaser names them. */
const processorsBySystem = {
  macos: ['amd64', 'arm64'],
  linux: ['386', 'amd64', 'arm', 'arm64'],
  windows: ['386', 'amd64', 'arm64'],
} as const;

/** One of the systems a CLI is built for. */
type BuiltSystem = keyof typeof processorsBySystem;

/** Go's own name of each system. */
const goSystems: Readonly<Record<BuiltSystem, string>> = {
  macos: 'darwin',
  linux: 'linux',
  windows: 'windows',
};

/** The archive format each system's users open without another tool. */
const archiveFormats: Readonly<Record<BuiltSystem, string>> = {
  macos: 'zip',
  linux: 'tar.gz',
  windows: 'zip',
};

/** The file each shell's completion script is packed as; `@completion` names the shells. */
const completionExtensions: Readonly<Record<string, string>> = {
  bash: 'bash',
  zsh: 'zsh',
  fish: 'fish',
  pwsh: 'ps1',
};

/**
 * Writes free text of the config as a YAML string that GoReleaser reads back unchanged: it expands
 * `{{ … }}` in most values, which could otherwise print a secret of the release.
 *
 * @param text - the text.
 * @returns the quoted string, each `{{` written as the template that gives `{{`.
 */
const toLiteralYaml = (text: string): string => JSON.stringify(text.replaceAll('{{', '{{ "{{" }}'));

/**
 * Writes free text for the cask, a Ruby file in which GoReleaser puts it between double quotes: on one
 * line, with nothing that ends the string or runs code in it.
 *
 * @param text - the text.
 * @returns the quoted YAML string.
 */
const toCaskYaml = (text: string): string =>
  toLiteralYaml(
    text
      .replace(/[\s\p{Cc}]+/gu, ' ')
      .replaceAll('"', "'")
      .replaceAll('\\', '/')
      .replaceAll('#{', '# {')
      .trim(),
  );

/** Writes an address so that a value GoReleaser does not expand holds no template either. */
const toAddressYaml = (address: string): string =>
  toCaskYaml(address.replaceAll('{', '%7B').replaceAll('}', '%7D'));

/**
 * The commands that run before the builds: they write the completion scripts and the man page the archives
 * and the packages carry. Only the binary's name reaches the shell, and `CliShapeFinder` refuses one that is
 * more than letters, digits, `.`, `_` and `-`.
 */
const renderHookLines = (binaryName: string): string[] => [
  'before:',
  '  hooks:',
  '    - mkdir -p completions',
  ...Object.entries(completionExtensions).map(
    ([shell, extension]) =>
      `    - sh -c "go run ./cmd/${binaryName} @completion ${shell} > completions/${binaryName}.${extension}"`,
  ),
  `    - go run ./cmd/${binaryName} @manpages -o man`,
];

/** One system's build: the time of the commit, no local path and no debug table, so a rebuild is the same. */
const renderBuildLines = (system: BuiltSystem, binaryName: string): string[] => [
  `  - id: ${system}`,
  `    main: ./cmd/${binaryName}`,
  `    binary: ${binaryName}`,
  "    mod_timestamp: '{{ .CommitTimestamp }}'",
  '    env:',
  '      - CGO_ENABLED=0',
  '    flags:',
  '      - -trimpath',
  '    ldflags:',
  '      - -s -w',
  `    goos: [${goSystems[system]}]`,
  `    goarch: [${processorsBySystem[system].map((processor) => `'${processor}'`).join(', ')}]`,
];

/** One system's archive, with the completions, the man page and the repository's own documents. */
const renderArchiveLines = (system: BuiltSystem): string[] => [
  `  - id: ${system}`,
  `    ids: [${system}]`,
  `    name_template: '{{ .ProjectName }}_{{ .Version }}_${system}_{{ .Arch }}{{ with .Arm }}v{{ . }}{{ end }}'`,
  `    formats: [${archiveFormats[system]}]`,
  '    files:',
  '      - LICENSE*',
  '      - README*',
  '      - CHANGELOG*',
  '      - completions/*',
  '      - man/*/*',
];

/** The Linux packages. Debian's zsh reads completions from a directory of its own. */
const renderPackageLines = ({
  binaryName,
  description,
  homepage,
  licenseName,
  maintainer,
}: IGoreleaserConfigRequest): string[] => [
  'nfpms:',
  '  - id: packages',
  '    ids: [linux]',
  `    package_name: ${binaryName.toLowerCase().replaceAll('_', '-')}`,
  ...(homepage === null ? [] : [`    homepage: ${toAddressYaml(homepage)}`]),
  `    maintainer: ${toLiteralYaml(maintainer)}`,
  `    description: ${toLiteralYaml(description)}`,
  `    license: ${toLiteralYaml(licenseName)}`,
  '    bindir: /usr/bin',
  '    formats: [apk, deb, rpm, termux.deb, archlinux]',
  '    contents:',
  ...[
    [`completions/${binaryName}.bash`, `/usr/share/bash-completion/completions/${binaryName}`],
    [`completions/${binaryName}.fish`, `/usr/share/fish/vendor_completions.d/${binaryName}.fish`],
    [`completions/${binaryName}.zsh`, `/usr/share/zsh/site-functions/_${binaryName}`],
  ].flatMap(([source, destination]) => [
    `      - src: ${String(source)}`,
    `        dst: ${String(destination)}`,
  ]),
  `      - src: completions/${binaryName}.zsh`,
  `        dst: /usr/share/zsh/vendor-completions/_${binaryName}`,
  '        packager: deb',
  `      - src: man/man1/${binaryName}.1.gz`,
  `        dst: /usr/share/man/man1/${binaryName}.1.gz`,
];

/** The cask GoReleaser pushes to the tap. Its token has a default, so a snapshot runs without the secret. */
const renderCaskLines = (
  { binaryName, description, homebrewTapRepo }: IGoreleaserConfigRequest,
  homebrew: ICliHomebrewModel,
): string[] => {
  const [owner = '', name = ''] = homebrewTapRepo?.split('/') ?? [];
  return [
    '',
    'homebrew_casks:',
    `  - name: ${binaryName}`,
    '    ids: [macos, linux]',
    '    repository:',
    `      owner: ${toLiteralYaml(owner)}`,
    `      name: ${toLiteralYaml(name)}`,
    `      token: '{{ envOrDefault "${homebrewTapTokenVariable}" "" }}'`,
    ...(homebrew.homepage === null ? [] : [`    homepage: ${toAddressYaml(homebrew.homepage)}`]),
    `    description: ${toCaskYaml(homebrew.description ?? description)}`,
    `    binaries: [${binaryName}]`,
    '    manpages:',
    `      - man/man1/${binaryName}.1.gz`,
    '    completions:',
    ...['bash', 'zsh', 'fish'].map((shell) => `      ${shell}: completions/${binaryName}.${shell}`),
  ];
};

/** Signing and notarisation, which run only where the certificate's secret is set (D207). */
const notarizeLines: readonly string[] = [
  '',
  'notarize:',
  '  macos:',
  `    - enabled: '{{ isEnvSet "${macosCertificateVariable}" }}'`,
  '      ids: [macos]',
  '      sign:',
  `        certificate: '{{ .Env.${macosCertificateVariable} }}'`,
  "        password: '{{ .Env.MACOS_SIGN_PASSWORD }}'",
  '      notarize:',
  "        issuer_id: '{{ .Env.MACOS_NOTARY_ISSUER_ID }}'",
  "        key_id: '{{ .Env.MACOS_NOTARY_KEY_ID }}'",
  "        key: '{{ .Env.MACOS_NOTARY_KEY }}'",
];

/**
 * Writes `.goreleaser.yml` (F39, M10 task 820; D207): three builds with an archive each, the Linux packages,
 * and a Homebrew cask and Apple's notary only when the config asks for them.
 *
 * @remarks
 * - Written from GoReleaser's own documentation (goreleaser.com/customization, version 2.18), not from a
 *   generated CLI (R37). The CLI's version is its own constant (`pkg/cmd/version.go`), so no build flag sets it.
 * - The release exists when GoReleaser runs: stainlex creates it, with the changelog's section, once it has pushed
 *   the tag (F38). GoReleaser keeps those notes and adds its files; `prerelease` repeats what stainlex set, since
 *   GoReleaser writes the flag again. A file that is there already is replaced, so a failed run can be run again.
 *
 * @param request - the CLI's names and what the config says of its release.
 * @returns the file's text.
 */
export const renderGoreleaserConfig = (request: IGoreleaserConfigRequest): string => {
  const { binaryName, homebrew, isMacosNotarized, isPrerelease } = request;
  const systems = Object.keys(processorsBySystem) as BuiltSystem[];
  const lines = [
    '# Builds the program for macOS, Linux and Windows. See https://goreleaser.com.',
    'version: 2',
    '',
    `project_name: ${binaryName}`,
    '',
    ...renderHookLines(binaryName),
    '',
    'builds:',
    ...systems.flatMap((system) => renderBuildLines(system, binaryName)),
    '',
    'archives:',
    ...systems.flatMap(renderArchiveLines),
    '',
    'snapshot:',
    "  version_template: '{{ .Version }}-next'",
    '',
    '# The release and its notes are written before this runs.',
    'changelog:',
    '  disable: true',
    '',
    'release:',
    '  mode: keep-existing',
    `  prerelease: '${String(isPrerelease)}'`,
    '  replace_existing_artifacts: true',
    '',
    ...renderPackageLines(request),
    ...(homebrew === null ? [] : renderCaskLines(request, homebrew)),
    ...(isMacosNotarized ? notarizeLines : []),
  ];
  return `${lines.join('\n')}\n`;
};
