import { CliStructureArea } from './enums/cli-structure-area.enum.js';
import type { ICliStructureDifference } from './interfaces/i-cli-structure-difference.js';
import type { ICliStructurePin } from './interfaces/i-cli-structure-pin.js';

/** The differences from each of the three pins. */
const sharedDifferences: readonly ICliStructureDifference[] = [
  {
    area: CliStructureArea.files,
    reason:
      "F35 (2026-12-06, M5b task 469): a runtime's own unit tests are not written into an SDK",
    onlyInPin: ['<runtime tests>'],
  },
  {
    area: CliStructureArea.files,
    reason: 'R37: the JSON viewer is written from the design alone, in files of its own',
    onlyInStainlex: ['rawview', 'scan', 'search', 'text', 'tree'].map(
      (stem) => `internal/jsonview/${stem}.go`,
    ),
  },
  {
    area: CliStructureArea.files,
    reason:
      'R55: only opening the viewer may question the terminal, so it reads keys and sizes itself',
    onlyInStainlex: ['keys', 'terminal', 'terminal_unix', 'terminal_windows'].map(
      (stem) => `internal/jsonview/${stem}.go`,
    ),
  },
  {
    area: CliStructureArea.files,
    reason: 'R39, R63: piped data keeps the type and the digits it is written with',
    onlyInStainlex: ['internal/requestflag/yaml.go'],
  },
  {
    area: CliStructureArea.files,
    reason: 'R82: help marks required flags and lists allowed values',
    onlyInStainlex: ['internal/requestflag/usage.go'],
  },
  {
    area: CliStructureArea.files,
    reason: 'R58: a download replaces a file only when it is complete',
    onlyInStainlex: ['pkg/cmd/cmdutil_save.go'],
  },
  {
    area: CliStructureArea.files,
    reason:
      'D201, R37: the runtime is the same over both Go surfaces; what the API decides is this file',
    onlyInStainlex: ['pkg/cmd/clientoptions.go'],
  },
  {
    area: CliStructureArea.scripts,
    reason: 'Appendix C.7: it uploads to the hosted service',
    onlyInPin: ['utils/upload-artifact.sh'],
  },
  {
    area: CliStructureArea.scripts,
    reason:
      'F35 (G28, T14): the mock server reads the spec from the repository, not from an address',
    onlyInStainlex: ['mock-spec.json'],
  },
  {
    area: CliStructureArea.releaseKeys,
    reason:
      'D207, F38: stainlex creates the release, with its notes, and GoReleaser adds the files',
    onlyInStainlex: [
      'changelog',
      'changelog.disable',
      'release',
      'release.mode',
      'release.prerelease',
      'release.replace_existing_artifacts',
    ],
  },
  {
    area: CliStructureArea.releaseKeys,
    reason: "R37 (task 820): the config is written from GoReleaser's documentation, and says more",
    onlyInStainlex: [
      'builds.flags',
      'nfpms.description',
      'nfpms.id',
      'nfpms.ids',
      'nfpms.package_name',
    ],
  },
];

/** The differences from the pins that have no mock server of their own and publish to no Homebrew tap. */
const olderPinDifferences: readonly ICliStructureDifference[] = [
  ...sharedDifferences,
  {
    area: CliStructureArea.scripts,
    reason: "Design §2 (appendix A.34): the generated tests start S's mock server",
    onlyInStainlex: ['mock'],
  },
  {
    area: CliStructureArea.releaseKeys,
    reason:
      'D207: written with `publish.homebrew` and `publish.macos`, which these CLIs do not use',
    onlyInStainlex: [
      'homebrew_casks',
      ...[
        'binaries',
        'completions',
        'description',
        'homepage',
        'ids',
        'manpages',
        'name',
        'repository',
      ].map((key) => `homebrew_casks.${key}`),
      'notarize',
      'notarize.macos',
    ],
  },
];

/**
 * The pinned CLIs of the M10 design, each with every difference that a ruling, a decision or an evidence row
 * explains (task 828). A difference that nothing explains is a finding, and has no place here. No text of theirs
 * is here, only names.
 */
export const cliStructurePins: readonly ICliStructurePin[] = [
  { letter: 'C', name: 'courier-cli-073a3adb', differences: olderPinDifferences },
  { letter: 'L', name: 'llama-parse-cli-1053fc40', differences: olderPinDifferences },
  {
    letter: 'S',
    name: 'stainless-api-cli-7840ca61',
    differences: [
      ...sharedDifferences,
      {
        area: CliStructureArea.files,
        reason: "Appendix A.12: the vendor's own mock of its service, written by hand",
        onlyInPin: [
          'internal/cmd/mock-server/main.go',
          'internal/mockstainless/builders.go',
          'internal/mockstainless/mock.go',
          'internal/mockstainless/progressive.go',
          'internal/mockstainless/server.go',
        ],
      },
      {
        area: CliStructureArea.scripts,
        reason: "Appendix A.12: the vendor's own script, in no other pin",
        onlyInPin: ['build-demo-gif'],
      },
      {
        area: CliStructureArea.releaseKeys,
        reason:
          "R37 (task 820): GoReleaser's documentation of a cask names no `license`, and spells `binary` `binaries`",
        onlyInPin: ['homebrew_casks.binary', 'homebrew_casks.license'],
        onlyInStainlex: ['homebrew_casks.binaries', 'homebrew_casks.ids'],
      },
    ],
  },
];
