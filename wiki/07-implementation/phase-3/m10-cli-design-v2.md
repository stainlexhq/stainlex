---
title: M10 CLI target design (v2) — F30, the generated Go CLI at Stainless parity
version: 2
status: draft 2026-12-24; every decision ruled overnight by delegation (D200–D209), pending the maintainer's morning review
milestone: M10
---

# M10 CLI target design (v2)

Stainlex is the open-source SDK generator with the full functionality of Stainless and native `stainless.yml`
migration. Milestone M10 builds [F30, the CLI target](../../02-spec/f30-cli-target.md): `targets.cli` writes a Go
command-line tool for the customer's API that wraps the Go SDK [F23](../../02-spec/f23-go.md) writes.

This page replaces the 2026-12-09 draft ([v1](m10-cli-design-v1.md), never built). Two things changed since then:
- Four generated Stainless CLIs are now pinned, so every shape below is cited as file:line instead of UNCONFIRMED.
- M18 made Go v1 pagination complete, which invalidates v1's decision 3 ("v2 only").

Pages:
- this one: §0 decisions, §1 goals, §2 layout, §3 behaviour, §4 placement in stainlex, §5 least brain work,
  §6 competitors and §7 migration;
- the [appendix](m10-cli-design-appendix-v2.md): §A evidence register, §B UNCONFIRMED rows, §C M18 obligations,
  §D seams required from M8 v2, §E keys registered with M19, §F conformance map, §G acceptance and proof;
- tasks: the [M10 plan](m10-cli-plan-v2.md) and [tasks 2](m10-cli-plan-tasks-2-v2.md); decisions:
  [decision log, M10](../../06-decisions/decision-log-phase-3-m10-v1.md).

**Evidence keys.** Each pin is a commit in `test/reference/<name>/reference.json`, fetched read-only with
`pnpm reference:fetch <name>`:

| Key | Pin | Binary | Notes |
|---|---|---|---|
| **C** | `courier-cli-073a3adb` | `courier` | All generated. One local change: `go.mod:48` replaces the SDK with `./gosdk` (`README.md:21` explains it) |
| **L** | `llama-parse-cli-1053fc40` | `llp` | All generated; the only MIT pin; has paginated lists and a multipart upload |
| **M** | `mercury-cli-0de71ea3` | `mercury` | Generated, plus hand-written `internal/auth`, `internal/updatecheck`, `internal/yamlcolor` and `scripts/install.sh` |
| **S** | `stainless-api-cli-7840ca61` | `stl` | Mixes in hand-written commands (§A.12). Used only where C, L and M agree, or for publish blocks the others do not configure |

A shape counts as generated when C, L and M carry it, or when it sits in a file whose line 1 is the
generated-file banner. Castiron output (openai-go `e75e3aaf`) is inadmissible and is not used.

---

## 0. Decisions

The maintainer delegated every ruling for the night. Each ruling below is the scalable, long-term option, at Stainless
parity first, using the standard tool and one generic seam. The maintainer may overturn any of them in the morning.

| # | Question | Options | Ruling | Why | Cost if wrong |
|---|---|---|---|---|---|
| **D200** | Where the CLI lives and how it reaches the SDK | (a) its own repo and Go module, requiring the published Go SDK at a version; (b) a `cmd/<binary>` subpath inside the Go SDK repo; (c) a standalone CLI that bundles its own client (the competitor-research recommendation) | **(a)**; and a `cli` target with no `go` target stays refused by the existing `MissingDependencySDK` (Fatal), whose message says "add `targets.go`" (R-3) | Three of the four pins require the published SDK: S `go.mod:18`, L `go.mod:13`, M `go.mod:6`. C's `replace => ./gosdk` (`go.mod:48`) breaks `go install` (`README.md:21`). (b) as a root module would put about 40 TUI requires into every SDK user's graph (C `go.mod:5-48`). As a nested module it needs prefixed tags, which `go.registry-publisher.ts:20-23` does not handle and GoReleaser supports only in Pro (`tag_prefix`, goreleaser.com/customization/monorepo, retrieved 2026-12-24). Every migrating user already has an `<x>-cli` repo (P12). Local builds need no publish (§4.4) | **High**: a Go module path is permanent once published. (b) later only moves the repo plumbing |
| **D201** | Go surface | (a) v2 only; (b) v1 and v2 | **(b)** | v1 is the default whenever `enable_v2` is absent (`surface-selection.service.ts:50`), and M18 now writes a v1 auto-pager (`v1-pagination-file.service.ts:193`). The CLI touches only parts both surfaces share (§3.2), and `option.*` lives in `runtime/common`. Whether Stainless itself builds a CLI over a v1 SDK is UNCONFIRMED (U-11): this is a superset, not parity | Medium: twice the build variants (817, 825, 826). Accepted, because v2-only would break zero config |
| **D202** | CLI framework, runtime and dependency vintage | (a) the pins' stack, at the newest admissible Stainless output's versions, with fixed runtime files written fresh; (b) cobra; (c) copy the pins' runtime; (d) freeze the C/L/M versions | **(a)**: urfave/cli/v3 v3.6.2, cli-docs/v3 **v3.1.0** (stable), bubbletea v1.3.10, x/term v0.2.2, goccy/go-yaml v1.19.2, plus bubbles and lipgloss at S's pins (S `go.mod:5-24`, its hand-only deps excluded). The runtime follows C=L=M behaviour plus S's generator-side deltas (`Flag.Local`, `NO_COLOR`). **Vintage policy (R-5):** the seeded set follows the newest admissible Stainless CLI pin. A pin refresh bumps it in one task (seed and `go.sum` constants), the same rule as `go-module-requirements.constant.ts` | S (alpha.89) is the newest output. Its runtime differs from C only in small generator deltas (`requestflag.go` +`Local`, about 10 lines; `explorer.go` and `autocomplete.go` identical). Writing an alpha docs library into every customer's `go.mod` when a stable one ships in a Stainless output is wrong. The M5 rule forbids copying. Size: 4,827 runtime lines plus 2,676 test lines (C, `wc -l`) | Low. A version bump is a seed plus constants change; task 813 catches help or man drift |
| **D203** | Command tree and how a command calls the SDK | (a) colon-joined groups at the root (`providers:catalog`), each method a leaf; the body travels as request options, with empty typed params; (b) space-nested groups (F30's prose); (c) typed params built from flags | **(a)** | C `cmd.go:121` uses `providers:catalog`; C `audience.go:204` passes `AudienceUpdateParams{}`, and `flagOptions` (`flagoptions.go:318`) carries path, query, header and body as `option.*`. (c) would need a mapping for every v1 and v2 param type | Low. F30's space form becomes a dated note; a space form later is an alias in `cmd.go` |
| **D204** | How the CLI target gets Go names | (a) `packages/targets/cli` imports only a narrow `@stainlex/target-go/naming` subpath, allowed by one placement rule; (b) move Go naming into a shared package; (c) a second writer inside `targets/go` | **(a)** | The CLI must emit exactly the SDK's names (`client.Audiences.Get`, `courier.AudienceUpdateParams`). (b) moves a large, census-tested shipped service for one consumer. (c) breaks "one directory, one `create*Module`, one registry", which the support matrix reads | Low. (b) remains possible behind the same exports |
| **D205** | Output formats and defaults | (a) the pins' seven formats; `auto` means `json`; the explorer, pager and colour only on a terminal, colour off under `NO_COLOR`; the config defaults set each command's format default; (b) add `table` or TOON (Speakeasy); (c) auto-open the explorer for list and retrieve (anthropic-cli docs) | **(a)** | C `cmdutil.go:30` lists the formats, `:391-395` maps `auto` to `json`, `:396-404` falls back off a terminal, `:479` pages only past the screen. Colour: S `cmdutil.go:348-352` checks `NO_COLOR` before `FORCE_COLOR` (no-color.org, retrieved 2026-12-24); C `:301-312` has `FORCE_COLOR` only. (c) is in no pin, and TOON is agent work for M11 | Low. A format is one switch case later |
| **D206** | Credentials, agent behaviour and the vendor-auth seam | (a) parity: each client option is a global flag sourced from its `read_env`, the flag winning; non-TTY output is plain JSON; errors go to stderr with exit 1; vendor auth is added by editing `getDefaultRequestOptions`, kept by F37; (b) add a keychain, `--api-key-stdin` and `auth login`; (c) add agent detection, `--dry-run` and TOON; (d) a named hook file that the runtime calls | **(a)**. **R-2:** no hook file, because F37's three-way merge keeps hunks in any generated file, fixed runtime included. That is how S's auth edit survives (S `cmdutil.go:77-82`); task 835 proves it | C `cmd.go:81-84` (`--api-key` from `COURIER_API_KEY`), M `cmd.go:86-89` (`--environment`), C `main.go:43,63`. Login is API-specific OAuth (M `internal/auth/oauth.go`, S `authconfig.go`), so it cannot be generic. A keychain is possible without cgo (M uses `zalando/go-keyring`, `go.mod:19`), but it is not in the generated base; vendors add it. Agent extras belong to M11. The README leads with env vars over `--api-key` (cli.md) | Low. If F37 lost hunks in fixed files, vendors would lose auth, and task 835 guards against that |
| **D207** | Release pipeline and the CLI's version line | (a) the pins' GoReleaser file: completion and man-page before-hooks (bash, zsh, fish), three builds, archives that carry both, `nfpms` always, `homebrew_casks` with `publish.homebrew`, `notarize` with `publish.macos`; plus `ci`, `publish-release` and `release-doctor` workflows (S's set), with stainlex's own release PR and tag (F38) instead of release-please; (b) F30's "no Linux packages" | **(a)**. **R-1:** the CLI keeps its own version and manifest in its own repo. An SDK release bumps the CLI's `go_sdk_version` with a `fix(deps)` commit, which is a patch bump. **R-4:** npm launchers, curl installers and WinGet are not generated (no generated pin has them); F37 keeps a vendor's hand-added ones | All four pins emit `nfpms` (C `.goreleaser.yml:68-80`); S `:81-111` (cask, and notarize gated by `isEnvSet` at `:100`). C's `release-please.yml:5-10` says it was added by hand, and S has none. C's `publish-npm` job is hand-added. Versions: C 6.6.3 on SDK v4.46.0, M 0.18.0 on 0.19.0, S alpha.89 on 0.30.0 (`version.go:5` against `go.mod`). This amends F30's out-of-scope line and settles "`macos: true` without secrets": notarisation is skipped | Low. A user who wants release-please keeps the hand file through F37 |
| **D208** | Proof: the conformance driver and generated tests | (a) a Go driver that runs the built binary for each scenario call against the scripted server; generated `pkg/cmd/*_test.go` against the F35 mock server; (b) a Node runner in core | **(a)** | The same protocol and `builtBinary` kind as the Go driver, and conformance imports no generator code. The generated test shape is C `audience_test.go:12-60` and S `org_test.go:11-20` | Low |
| **D209** | Zero-config defaults and new keys | (a) `targets.cli: {}` works: the repo is `targets.cli.production_repo`, else the Go repo with a trailing `-go` swapped for `-cli`, else the Go repo name plus `-cli` (never a guessed strip); the binary is the repo name; a Note fires **every time** either value is derived; no new stainlex keys; (b) make `production_repo` and `binary_name` required; (c) add CLI-only stainlex keys | **(a)** | Every pin follows `<x>-go` → `<x>-cli`. `binary_name` defaulting to the repo name is Stainless's documented default (cli.md), so a migrated config keeps its shipped binary. All four pins override the binary (U-7), so silence would ship `acme-cli` unnoticed. The Note `CLI/DerivedName` says: "repo acme/acme-cli and binary acme-cli were derived; set targets.cli.production_repo and targets.cli.binary_name to pin them" | **High**: the derived repo becomes a permanent module path and binary name. The every-time Note is the mitigation |

Settled by evidence rather than by a ruling (each one was UNCONFIRMED in v1):
- the downloaded-file flag is `--output` with `-o` (M `invoice.go:331-334`);
- `--max-items` caps a paginated list (L `batch.go:135-138`);
- `--raw-output` / `-r` (C `cmd.go:76-80`);
- stdin is YAML or JSON, merged with flags, flags winning (C `flagoptions.go:351,383`);
- a positional first argument fills an unset path parameter (C `audience.go:143-146`);
- man pages and completions are produced by the binary (`@manpages`, `@completion`; C `cmd.go:528-567`).

---

## 1. Goals

1. A shipped `cli` target in `packages/targets/cli`, which requires `go`. Its output matches the pins' layout and
   behaviour for any spec the Go target writes.
2. Every M18 obligation (appendix §C).
3. Proof: `go build`, `go vet` and `go test` on the generated CLI for petstore-v3, Spotify and Honcho; the CLI
   conformance driver green on every expressible scenario; F30 acceptance 1–5 (appendix §G).

The Go SDK's own behaviour stays with F23. Hosted services stay out (P8).

---

## 2. Generated layout (parity)

Each path appears in C, L and M unless marked otherwise. "Fixed" means written once in
`packages/targets/cli/runtime/` with module-path slots; "written" means rendered per spec.

| Path | Kind | Evidence |
|---|---|---|
| `cmd/<binary>/main.go` | written (module and SDK import, error type, base-URL env) | C `main.go:19-65` |
| `pkg/cmd/cmd.go` | written: root command, global flags, resource groups, `@manpages`, `@completion`, `__complete` | C `cmd.go:26-92`, `:528-608` |
| `pkg/cmd/version.go` | written: `const Version = "…" // x-release-please-version` | C `version.go:5` |
| `pkg/cmd/<resourcepath>.go` | written: one per resource node, named by the concatenated lower-case path | C `audience.go`, `providercatalog.go` |
| `pkg/cmd/<resourcepath>_test.go` | written: generated tests | C `audience_test.go:12-60` |
| `pkg/cmd/cmdutil.go`, `cmdutil_unix.go`, `cmdutil_windows.go`, `flagoptions.go`, `suggest.go` | fixed, with SDK import slots | C (no banner on line 1) |
| `internal/{apiform,apiquery,autocomplete,binaryparam,debugmiddleware,jsonview,mocktest,requestflag}/` | fixed | §A.11 (identical across pins) |
| `scripts/{bootstrap,build,format,link,lint,run,test,unlink,mock}` | written (binary and SDK module path) | C `scripts/*`; `mock` from S `scripts/test:15-54` |
| `.goreleaser.yml` | written | C `.goreleaser.yml:1-80`; S `:81-111` |
| `.github/workflows/{ci,publish-release,release-doctor}.yml` | written, without Stainless-hosted steps; S's set (D207) | C `ci.yml`, S `publish-release.yml:9-38` |
| `bin/check-release-environment` | written | C `release-doctor.yml:19` |
| `.stats.yml` | written: `configured_endpoints` | C `.stats.yml:1` |
| `go.mod`, `go.sum` | written (§4.4) | S `go.mod:1-24` |
| `README.md`, `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md` | F34 artefacts | L `README.md:1-136` |

Left out because they are Stainless-hosted (the hosted-name guard, appendix §C.7):
- `scripts/utils/upload-artifact.sh` and the CI upload steps to `pkg.stainless.com` (C `ci.yml:135-150`);
- the `stainless-sdks/*` link steps (C `ci.yml:93-96`);
- the `STAINLESS_API_KEY` setup.

---

## 3. Behaviour

### 3.1 Command tree
- The root holds one group per resource node with at least one enabled method. The group name is the kebab path
  joined by `:` (`users:preferences`, C `cmd.go:491`), with `Category: "API RESOURCE"` and `Suggest: true`
  (C `cmd.go:88-90`).
- Group order is resource declaration order; leaf order is method declaration order (C `cmd.go:99-105` follows the
  config).
- `$client` methods are root leaves (F30). Their shape is UNCONFIRMED, since no pin has one (§B U-1).
- A leaf's name is the kebab method name (`list-members`, C `audience.go:121`). Its `Usage` is the method
  description (C `:19`). `HideHelpCommand: true` (C `:29`).
- A method with `cli.enabled: false` writes no leaf, and a group left empty is dropped (F30 acceptance 4).
- **Collisions.** Two nodes that kebab to the same group name, or two leaves with one name in a group, raise the Error
  `CLI/CommandNameCollision`, with a `detail` naming both config paths.

### 3.2 Calling the SDK, on both surfaces
A handler (C `audience.go:140-180`; L `batch.go:236-288` for a list) does these steps:
1. Build the client: `<pkg>.NewClient(getDefaultRequestOptions(cmd)...)`.
2. Take a positional fallback for the first unset path parameter, then reject extra arguments.
3. Call `flagOptions(cmd, <nested query format>, <array query format>, <body kind>, <stdin taken>)`. The query
   formats come from the SDK model's query settings (C uses `Comma`, L uses `Repeat`). The body kind is `EmptyBody`,
   `ApplicationJSON`, `MultipartFormEncoded` or `ApplicationOctetStream`, from the request content type
   (`flagoptions.go:30-36`).
4. Call `client.<Svc…>.<Method>(ctx, <path args>, <pkg>.<Params>{}, options...)` with
   `option.WithResponseBodyInto(&res)`.
5. Pass the result to `ShowJSON` with the root's format, transform and raw-output.

Paginated methods, unless `--format raw`, call `<Method>AutoPaging` and pass the iterator to `ShowJSONIterator`
with `--max-items`. A binary response calls `writeBinaryResponse(response, os.Stdout, cmd.String("output"))`
(M `invoice.go:587`).

**Surface independence (D201).** Everything above lives in both Go surfaces:
- `NewClient`, positional path arguments, an empty params struct and `<Method>AutoPaging`;
- `option.With*`, in `runtime/common/option/requestoption.go:29-245`;
- the SDK error type with `RawJSON()`, `Request` and `Response` (C `main.go:41-43`).

The one surface slot is how a page item yields its raw JSON for the iterator (C `cmdutil.go:450-458`):
- v2 items have `RawJSON()`;
- v1 items expose it on `.JSON`, so the writer emits a one-line adapter for v1.

Task 806 proves both with a v1 and a v2 fixture.

### 3.3 Flags
- Every parameter becomes a `requestflag.Flag[T]` with exactly one of `PathParam`, `QueryPath`, `HeaderPath` or
  `BodyPath` set (C `audience.go:22-26`, `:42-46`, `:95-99`).
- `T` follows the schema, pointer for optional: `string`, `*string`, `int64`, `bool`, `float64`, `[]T`,
  `map[string]any`, `any`.
- Required flags are `Required: true`. A missing one fails before any request, with "Required flag … not set /
  Run '<cmd> --help'" (C `flagoptions.go:399-401`). Stdin can supply it (C `:358`).
- An object body property gets inner flags `--<prop>.<field>`, one level deep, through `requestflag.WithInnerFlags`
  (C `audience.go:65-88`). Deeper values are relaxed YAML or JSON in the outer flag (C `audience_test.go:33`).
- A `format: binary` string is `FileInput: true` (L `file.go:23-27`), so its value is a path with no `@` needed.
- A flag name comes from the SDK model's property name in kebab case, so `custom_casings` apply.
  `x-stainless-cli-data-alias` adds accepted aliases (C `flagoptions.go:611`). Reading that extension is a model
  field, through seam S3.

### 3.4 Input
- Piped stdin is parsed as YAML, which is a superset of JSON. Its keys fill unset path, query and header flags, and
  the rest merges with the body flags, flags winning (C `flagoptions.go:342-389`). A non-map body cannot merge with
  body flags (C `:390-394`).
- `@path` embeds a file in body, header and query values. A text file is sent as a string and a binary file as
  base64, decided by `isUTF8TextFile` (C `flagoptions.go:296`). `@file://` forces text and `@data://` forces base64
  (C `:189-205`). `\@` escapes a literal `@` (C `:183`).
- **Note (2026-12-25, R39 and R41, binding):** `@path` is honoured only in a value typed on the command line. In piped data
  a string that starts with `@` is sent as text, at any depth. Piped values keep the type they were decoded with, so a
  quoted `"1.0"` stays text.
- Multipart and octet-stream bodies stream the file instead (`EmbedIOReader`, C `:46-50`). `-` reads a file
  parameter from stdin, once.

### 3.5 Output
- The formats are `auto`, `explore`, `json`, `jsonl`, `pretty`, `raw` and `yaml` (C `cmdutil.go:30`).
- `auto` means `json` (C `:391-395`).
- `explore` runs the TUI on a terminal, and otherwise prints JSON with a warning, but only when the format was
  explicit (C `:396-404`, `:365`).
- `--transform` applies a GJSON path, per item for iterators (C `:451-458`).
- `--raw-output` prints strings unquoted (C `cmd.go:76-80`).
- Colour is off when `NO_COLOR` is set (S `cmdutil.go:348-352`), else follows `FORCE_COLOR`, then the TTY (C `cmdutil.go:301-312`).
- Iterators print straight to stdout until the output outgrows the terminal (`terminalHeight-3`, C `:479`), then
  stream into `$PAGER`, default `less` (C `:146-148`).
- **Config defaults (U-2).** `default_format` sets the `--format` flag's `Value` (C `cmd.go:49` shows `"auto"`).
  `default_error_format` sets `--format-error`'s. `default_json_get_format` and a method's `cli.format` set a
  command-level default, which the handler uses when `--format` is not explicit. `cli.filter` is the default
  transform. No pin sets these keys, so the rendering is a stainlex reading, recorded as U-2.

### 3.6 Errors and exit codes
- An SDK error prints `METHOD "URL": <status> <text>` to stderr (C `main.go:43`). The body follows, shaped by
  `--format-error` and `--transform-error` (C `:44-51`).
- Other errors print the buffered usage error, or the message (C `:56-61`).
- The exit code is 1, or a `cli.ExitCoder`'s code (C `main.go:34-39`).
- An invalid base URL in the env or a flag fails before parsing, with "missing a scheme" (C `main.go:26-31`,
  `cmdutil.go:34-39`).

### 3.7 Global flags and credentials
Global flags, in pin order (C `cmd.go:33-85`): `--debug`, `--base-url`, `--format`, `--format-error`, `--transform`,
`--transform-error`, `--raw-output/-r`, then one flag per client option. Client option flags:
- each is named from the option and sourced from its `read_env` (`cli.EnvVars`, C `:81-84`; S `:93-95` adds a
  non-credential option);
- `--environment` is added when the client has more than one environment (M `cmd.go:86-89`), validated against
  their names (M `cmdutil.go:46-51`);
- `--debug` adds a redacting request logger middleware (C `flagoptions.go:327-329`, `internal/debugmiddleware`).

Default request headers (C `cmdutil.go:41-58`):
- `User-Agent: <Client>/CLI <version>`;
- `X-Stainless-Lang: cli`, `X-Stainless-Runtime: cli`, `X-Stainless-Package-Version`, `X-Stainless-CLI-Command`.

These headers are kept as Stainless sends them, as the default for SDK headers is
([from-stainless-files S9](../../04-migration/from-stainless-files-v1.md)). `client_settings.omit_stainless_headers`
drops them the same way.

### 3.8 Completion, man pages, explorer
- `@completion <shell>` prints the bash, zsh, fish or pwsh script, and `__complete` answers it
  (C `cmd.go:556-567`). `main.go` skips flag parsing under `__complete` (C `main.go:22-24`, `:67-74`).
- `@manpages [-o dir] [--gzip] [--text]` writes `man1/<binary>.1[.gz]` through `docs.ToManWithSection`
  (C `cmd.go:528-608`).
  Defaults (2026-12-25, lane A review I3): `-o man`, compressed unless `--text` is given; both flags write both.
- Determinism (F30 acceptance 5, P3): the man page carries no clock date. `cli-docs` renders from the command tree
  only. Task 813 asserts two runs are byte-identical, and pins the template if the library ever adds a date.
- The explorer (`internal/jsonview`) is a bubbletea fold-and-search model (C `explorer.go`). Its tests drive the
  model with scripted key messages and assert the rendered string, never a real terminal.

### 3.9 Unsupported methods
These follow Stainless's warn-and-omit default ([cli.md](../../03-stainless-reference/targets/cli.md), unsupported
cases). Each raises one Warning with a `detail`:
- non-HTTP methods (`webhook_unwrap`, `websocket`): `CLI/UnsupportedMethodType`;
- cookie parameters: `CLI/UnsupportedCookie`;
- request content types other than JSON, multipart, octet-stream and form: `CLI/UnsupportedContentType`.

All three codes are already registered (`stainless-diagnostics.constant.ts:17-19`). The method is left out of the
CLI only, and stays in the Go SDK.

A method that is excluded for `go`, by a config `skip` or by `--skip-unsupported`, is excluded for `cli` too,
without a second Warning (seam S5).

SSE streaming methods: no pin has one (§B U-3). The ruling is that a streaming method prints each event as one line
of `jsonl`, through `<Method>Streaming`, on both surfaces. It is marked UNCONFIRMED in the support matrix.

---

## 4. Placement in stainlex

### 4.1 Package
`packages/targets/cli` (`@stainlex/target-cli`) contains:
- `createCliModule()`, which returns the writer, the conformance driver and `cliRefusalRegistry`;
- `CliWriter implements ITargetWriter`, with `target = 'cli'` and `releaseState` preview until task 831;
- `CliLanguageProfile`;
- `runtime/`, the fixed Go files;
- `conformance/`, the Go driver program.

It depends on `@stainlex/sdk-model`, `@stainlex/writer-kit` and the subpath `@stainlex/target-go/naming` (D204,
M8 711). M8 713 scaffolds the package. The CLI reads only the SDK model, never `@stainlex/config` (R56).

### 4.2 Writer flow
`inspect(model)` runs `CliShapeFinder`. It reports:
- the §3.9 Warnings;
- `CLI/CommandNameCollision`;
- `CLI/GoModuleUnresolved`: the Go target's module identity is missing (`requireModuleIdentity`,
  `module-path.service.ts:93`), with `detail` naming `targets.go.production_repo` or
  `targets.go.options.go_module_path_override`.

`write(model, ctx)`:
1. takes the Go-named model (`toModelWithDeclaredClassNames`);
2. builds an `ICliCommandTree` from resources, methods and the surface;
3. renders `cmd.go`, `main.go`, `version.go`, one resource file and test per node, `scripts/*`, `go.mod`, `go.sum`,
   `.stats.yml`;
4. appends the fixed runtime (module slots filled) and the F34 artefacts.

The publisher (task 820) writes `.goreleaser.yml`, the workflows and `bin/check-release-environment`.

### 4.3 Module identity
- **Module path.** `go_module_path_override`, else `github.com/<repositorySlug>` of the resolved CLI repo (D209),
  with the major-version suffix rule the Go target uses (C `go.mod:1` `/v6`).
- **SDK requirement.** `go_sdk_package`, else the Go SDK module path (`resolveModulePath`). The version is
  `go_sdk_version`, else the Go SDK's latest released version, read from the Go repo's own manifest (seam S6, `dependencyReleases`, M8 733). (2026-12-25, R35: `build` never reads the Go repo's release manifest, which G41 keeps out of the output; at build time `version` comes from `go_sdk_version` or the U-8 default, and M10 833 fills `version` and `goSumLines` at release.) L shows
  CLI and SDK on the same version (`go.mod:13`, `v1.12.0`).
- **`go` directive.** `go_language_version`, else the Go target's `defaultGoLanguageVersion`
  (`module-path.service.ts:105`). Pins carry `go 1.25` (C `go.mod:3`).

### 4.4 go.sum and offline checks
- `go.sum` holds the constant lines of the pinned third-party requirements (D202's set), written as the Go target
  writes its own (`go-module-requirements.constant.ts`).
- The SDK's own two lines (`h1:` of the module and of its `go.mod`) exist only once the SDK tag is published, and
  every pin commits them (L `go.sum:54-55`, S `go.sum:110-111`). They reach the writer as data (seam S6:
  `IDependencyRelease { version; goSumLines }`). When stainlex refreshes the CLI's release PR after an SDK tag (R-1,
  task 833), the action resolves those lines once, online, with `go mod download -json <sdk>@<tag>`. The writer then
  writes them into `go.sum`, deterministically from that input. The publish workflow therefore runs GoReleaser's
  `go run` hooks under the default `-mod=readonly` with a whole `go.sum`. Task 834 proves this against a local
  `GOPROXY=file://`.
- On a local build with no released SDK yet, the lines are absent, and checks use the `go.work` below.
  `scripts/bootstrap` keeps `go mod tidy -e` (C `scripts/bootstrap:22`) for contributors. **Note (2026-12-26, ruling
  R63, binding):** no `-e`. While the Go SDK is not published, `-e` deletes it from `go.mod` and still succeeds. The script
  fails, changes nothing, and names `scripts/link`.
- **Checks and conformance never edit `go.mod`.** `buildCheckConfigFiles` writes a check-only `go.work` in the check
  config directory, `use`-ing the CLI and the sibling Go SDK output, and runs with `GOWORK` set, `GOFLAGS=-mod=mod`
  and the seeded `GOMODCACHE` with `GOPROXY=off`. This needs the dependency's output path in `ICheckConfigContext`
  (seam S4).
- The check commands are the Go target's `go build ./...`, `go vet ./...` and `go test ./...`
  (`go-check-commands.constant.ts`). `go test` runs the generated tests against the F35 mock server that the check
  runner starts.

### 4.5 Seeds
`tools/seeds/go-modules.txt` gains the D202 set and its transitive pins, as listed in C `go.mod:5-48`:
- urfave/cli/v3 v3.6.2 and cli-docs/v3 v3.1.0;
- bubbletea v1.3.10, and bubbles and lipgloss at S's pseudo-versions (S `go.mod:6,10`);
- x/term v0.2.2, goccy/go-yaml v1.19.2, itchyny/json2yaml v0.1.4 and muesli/reflow v0.3.0, plus their transitive
  pins from S `go.sum`.
S's hand-only dependencies (glamour, huh, aurora, pkg/browser) are excluded. The set follows the newest admissible
pin (D202, R-5).

`pnpm seed:go` caches them, and the cache key changes.

---

## 5. Least-brain-work check (P11)

- **Zero config.** `targets: { go: {...}, cli: {} }` writes a working CLI. The repo comes from the Go repo
  (`acme-go` → `acme-cli`), the binary name from the repo name, and the env vars from `client_settings.opts.*.read_env`.
- **One command per job.** `stainlex build` writes and checks the SDK and the CLI together. `./scripts/run <args>`
  runs it. `./scripts/link ../acme-go` points it at a local SDK (C `scripts/link:10-17`). A tag push releases.
- **Errors say what to do next.**
  - `CLI/GoModuleUnresolved` names the key to set.
  - `CLI/DerivedName` (a Note, every time) says which repo and binary were derived and which keys pin them (D209).
  - `MissingDependencySDK` says "add `targets.go`" when the Go target is missing (R-3).
  - A collision names both config paths and suggests `cli.enabled: false` on one.
  - The binary's "Required flag … Run '<cmd> --help'" (C `flagoptions.go:401`) and its jaro-distance suggestions
    (C `suggest.go`).
- **New keys or flags.** None beyond Stainless's (appendix §E). Every generated flag is a pin flag.

---

## 6. Competitor comparison

| | Stainless | Speakeasy | Fern | Stainlex |
|---|---|---|---|---|
| Price and licence of the output | hosted, closed to new signups; Apache-2.0 output | quote; output AGPL or a paid token | quote; early access | free, AGPL generator with an output exception (D128); the CLI is the user's |
| Setup | account, Go SDK published first, then config | 3 prompts and gen.yaml | org, sdk-config, access | `cli: {}` beside `go:`; builds locally with no publish (§4.4) |
| Shape | urfave, colon groups, seven formats, GJSON | Cobra, TOON, table, jq | Rust, table/JSON | Stainless's exactly, so a migrated CLI's users notice nothing |
| Release | GoReleaser, cask, nfpm, notarise | GoReleaser, brew, WinGet, GPG | npm, Scoop, brew | Stainless's file, plus `release-doctor` naming each missing secret before the tag |
| Lock-in | generation is hosted | licence plus config | early access | plain Go with no stainlex import; leaving costs nothing |

What stainlex does better or more simply:
- no hosted pipeline;
- a local build needs no published SDK;
- an `excludedTargets` cascade, so the CLI never calls a method the SDK skipped;
- the release doctor lists every missing secret;
- every refusal is a support-matrix row.

---

## 7. Migration (through M19's importers into `stainlex.yml`)

- **Stainless.** `targets.cli.*` and `resources.*.methods.*.cli.*` copy unchanged into `stainlex.yml` (D166). The
  existing CLI repo keeps its module path, binary, flags and release file, so the first stainlex release PR is
  minimal. The M19 importer moves nothing CLI-specific; a hand-edited file is kept by F37's custom-code flow. A
  `replace` line like C's `go.mod:48` is custom code, kept by the same flow.
- **Speakeasy** (`gen.yaml` `cli:`), mapped by M19's Speakeasy importer:
  - `cliName` → `targets.cli.binary_name`;
  - `envVarPrefix` → `client_settings.default_env_prefix`;
  - `packageName` → `targets.cli.options.go_module_path_override`;
  - `generateRelease` → nothing, because release files are always written;
  - `removeStutter`, `interactiveTheme`, `enableCustomCodeRegions` → a Note: "no equivalent; command names follow
    resources".
  Users' scripts change from Cobra paths and `--jq` to resource paths and `--transform`; the importer report says so.
- **Fern** (the CLI generator in `generators.yml`): the binary name maps to `binary_name`. The Rust output has no
  stainlex equivalent, and the report says the CLI becomes Go.
- **Mintlify** has no CLI generator, so nothing maps.

Each mapping row above is registered with M19 as an importer table row (appendix §E), not as a new key.
