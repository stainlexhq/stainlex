import { type IRuntimeProvenanceEntry, RuntimeAdmissionClause } from '@stainlex/writer-kit';

/** C, courier-cli: the runtime llama-parse-cli and mercury-cli also ship (appendix A.11). */
const courier = '@073a3ad';
/** S, stainless-api-cli: the newest pin (D202). */
const stainlessApi = '@7840ca6';
/** L, llama-parse-cli: the second independent CLI. */
const llamaParse = '@1053fc4';

/**
 * The CLI runtime provenance manifest: one entry per runtime file the CLI writer ships, with the
 * reference file whose behaviour it follows and its row in the M10 design appendix, section A. The
 * shipped files name no source themselves, as `goRuntimeProvenance` does for the Go target. The
 * runtime files service (M10 task 803) checks the list against the shipped files. Sorted by path.
 */
export const cliRuntimeProvenance: readonly IRuntimeProvenanceEntry[] = [
  {
    path: 'internal/apiform/encoder.go',
    citation: `C internal/apiform/encoder.go:1-236${courier}; L internal/apiform/encoder.go${llamaParse} (A.16; the file name is cut with filepath.Base)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/apiform/form.go',
    citation: `C internal/apiform/form.go:1-20${courier}; L internal/apiform/form.go${llamaParse} (A.16)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/apiquery/encoder.go',
    citation: `C internal/apiquery/encoder.go:1-166${courier}; L internal/apiquery/encoder.go${llamaParse} (A.24; an unknown array format is an error)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/apiquery/query.go',
    citation: `C internal/apiquery/query.go:1-53${courier}; L internal/apiquery/query.go${llamaParse} (A.24)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/autocomplete/autocomplete.go',
    citation:
      'M10 design §3.8 and the docs of urfave/cli; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/autocomplete/shellscripts/bash_autocomplete.bash',
    citation:
      'M10 design §3.8 and the shell’s own manual; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/autocomplete/shellscripts/fish_autocomplete.fish',
    citation:
      'M10 design §3.8 and the shell’s own manual; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/autocomplete/shellscripts/pwsh_autocomplete.ps1',
    citation:
      'M10 design §3.8 and the shell’s own manual; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/autocomplete/shellscripts/zsh_autocomplete.zsh',
    citation:
      'M10 design §3.8 and the shell’s own manual; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/binaryparam/binary_param.go',
    citation: `C internal/binaryparam/binary_param.go:1-30${courier}; L internal/binaryparam/binary_param.go${llamaParse} (A.11, design §3.4)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/debugmiddleware/debug_middleware.go',
    citation: `C internal/debugmiddleware/debug_middleware.go:1-132${courier}; S pkg/cmd/flagoptions.go:330${stainlessApi} (A.4; the API's own credential names and an unread event stream are stainlex additions)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/jsonview/explorer.go',
    citation: 'M10 design §3.5 and §3.8; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/jsonview/keys.go',
    citation:
      'M10 design §3.5 and §3.8; ruling R55; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/jsonview/rawview.go',
    citation: 'M10 design §3.5 and §3.8; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/jsonview/scan.go',
    citation: 'M10 design §3.5 and §3.8; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/jsonview/search.go',
    citation: 'M10 design §3.5 and §3.8; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/jsonview/staticdisplay.go',
    citation: 'M10 design §3.5 and §3.8; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/jsonview/terminal.go',
    citation:
      'M10 design §3.5 and §3.8; ruling R55; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/jsonview/terminal_unix.go',
    citation:
      'M10 design §3.5 and §3.8; ruling R55; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/jsonview/terminal_windows.go',
    citation:
      'M10 design §3.5 and §3.8; ruling R55; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/jsonview/text.go',
    citation: 'M10 design §3.5 and §3.8; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/jsonview/tree.go',
    citation: 'M10 design §3.5 and §3.8; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/mocktest/mocktest.go',
    citation:
      'M10 design §2 and §4.4; the interface of tasks 802 and 809; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/requestflag/innerflag.go',
    citation: `C internal/requestflag/innerflag.go:1-289${courier}; C pkg/cmd/audience.go:65-88${courier}; S internal/requestflag/innerflag.go:1-289${stainlessApi} (A.9)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/requestflag/requestflag.go',
    citation: `C internal/requestflag/requestflag.go:1-992${courier}; S internal/requestflag/requestflag.go:57,104-106${stainlessApi} (A.9, A.21; S adds Local, and a field set by flag wins over piped data, design §3.4)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/requestflag/usage.go',
    citation: 'Ruling R82; written from the ruling and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/requestflag/yaml.go',
    citation: 'M10 design §3.3 and §3.4; written from the behaviour contract alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'pkg/cmd/cmdutil.go',
    citation: 'M10 design §3.5 to §3.7; written from the behaviour contract alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'pkg/cmd/cmdutil_save.go',
    citation: 'M10 design §3.5 to §3.7; written from the behaviour contract alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'pkg/cmd/cmdutil_unix.go',
    citation: 'M10 design §3.5 to §3.7; written from the behaviour contract alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'pkg/cmd/cmdutil_windows.go',
    citation: 'M10 design §3.5 to §3.7; written from the behaviour contract alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'pkg/cmd/flagoptions.go',
    citation:
      'M10 design §3.3 and §3.4; rulings R39 and R41; written from the behaviour contract alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'pkg/cmd/suggest.go',
    citation:
      'M10 design §3.8 and the docs of urfave/cli; written from the design and its tests alone (R37)',
    clause: RuntimeAdmissionClause.contract,
  },
];
