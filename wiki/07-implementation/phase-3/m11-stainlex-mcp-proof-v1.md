---
title: The M11 stainlex mcp proof (v1)
version: 1
status: draft 2026-12-26, sign-off pending
milestone: M11
---

# The M11 stainlex mcp proof (v1)

This page says what proves each acceptance criterion of [F47](../../02-spec/f47-stainlex-mcp.md), `stainlex mcp`, and
what is not proven. The criteria are the amended ones on that page.

**The runs.** Windows 11, Node 24.22.2, commit `6a8cbffc2`, 2026-12-26: `pnpm build`, then the end-to-end spec
`test/e2e/m11-stainlex-mcp.e2e.spec.ts` (5 of 5 passed) and 11 spec files of the command line (174 passed, 1 skipped),
each at the first attempt with `--maxWorkers=2`. Linux results come from the CI of the integration branch: run 51865522671, commit
`8b895d3c8`, on `ubuntu-26.04`. That commit is older; the source of the MCP services and their specs did not change since.

## 1. Acceptance

"Acceptance spec" is `apps/cli/src/services/mcp.acceptance.spec.ts` (17 of 17 passed on Windows and on Linux). "End-to-end spec" is
the one named above; it drives the built CLI over stdio.

| # | Criterion | Test | Windows | Linux |
|---|---|---|---|---|
| 1 | The tools of each level are listed, and a call returns what the CLI prints, with both protocol revisions | End-to-end spec, `f47-acceptance-1`, once for each revision. It lists `read` and `write`, and compares `lint` and `build` byte for byte and the built SDK file for file | pass | pass |
| 1 | The same for every tool | Acceptance spec, `prints one JSON value for every servable command`: one JSON value from each tool but `adopt`, with the calls that leave the machine stubbed. `mcp-tool-catalogue.service.spec.ts` pins the tools of every level | pass | pass |
| 2 | `lint` reports an unknown key at its place | Acceptance spec, `f47-acceptance-2` | pass | pass |
| 3 | `build` is hidden at `read`; at `write` it writes only its output paths, never integrates, and refuses a path it does not own | Acceptance spec, `f47-acceptance-3` | pass | pass |
| 4 | `migrate` at `read` writes nothing and offers no input that would | Acceptance spec, `f47-acceptance-4` | pass | pass |
| 4 | `migrate` at `write` writes nothing unless the call asks | The session in §3: `git status` is clean after the call | pass | not run |
| 5 | No tool makes a network request at `read` or `write`, with every cache empty | Acceptance spec, the four `f47-acceptance-5` tests. Four controls first prove that the recorder sees a request of this process, of git and of Go, and a program git starts | pass | pass |

## 2. What else is proven

| Statement | Test | Windows | Linux |
|---|---|---|---|
| Only JSON-RPC goes to stdout, over every tool at `write` | End-to-end spec, `writes only JSON-RPC lines to stdout across every tool` | pass | pass |
| The server exits `0` when the client closes stdin | End-to-end spec, `exits 0 when the client closes stdin` | pass | pass |
| No process is left when stdin closes during a build | End-to-end spec, `leaves no child process when stdin closes during a build` | pass | **not proven**, see §4 |
| Calls run in turn, and a cancelled call stops or never starts | `mcp-tool-call.service.spec.ts`, and the session in §3 | pass | pass (the spec) |
| Two runs of a `read` tool give the same bytes | Acceptance spec, `returns identical bytes for two runs of every read tool` | pass | pass |
| An import at `write` runs only when git can restore the files, and its undo restores them | Acceptance spec, `init moves files at write only when git can restore them` | pass | pass |
| No result holds a planted secret, git remotes with a password included (R44) | Acceptance spec, `puts no planted secret in any result`; `strip-url-credentials.function.spec.ts` | pass | pass |
| Long results go to a private folder, removed at the end (R43) | `mcp-result-folder.service.spec.ts` | 8 pass; the file-mode test is skipped | 9 pass |
| The packed CLI serves it too | `pack-cli.spec.ts` (11 of 11). The tarball, installed with `npm install` in an empty directory, gave the session of §3 line for line | pass | the spec only |

**The gate.** `pnpm build`, `pnpm typecheck`, `pnpm harness`, `tools/verify-wiki.py`, `tools/generate-exports.py`,
`check-phase-gate.py --self-test`, and ESLint on `apps/cli/src`, `test/e2e` and `test/support` pass on Windows. The exports were
generated and not committed, because they hold the pages of every lane.

## 3. A session over stdio

A script started the built CLI as an agent's client does, and wrote the JSON-RPC lines itself, without an MCP library.
The project is a new git repository with the acme fixture. Paths are replaced by `<project>`, long results are cut, and
"git status" is `git status --porcelain --ignored` in the project.

- **Listing:** 8, 11 and 13 tools by default, and 10, 19 and 25 with every toolset.
- **Read:** `lint` at `read`. **Write:** `build` at `write`, which wrote only `out/`.
- **Refused:** `build` and `lint` with `fix` at `read`; `build` with `push`, and `preview`, at `write`; `monitor_run`, `adopt`
  with `push`, and a chosen token variable at `remote`.
- **Cancelled:** a `build` that had started a process. It gave no answer, its process was gone, nothing was written, and
  the next two calls succeeded.

```text
node v24.22.2, win32, commit 6a8cbffc2

# stainlex mcp --cwd <project>
<- initialize: protocol 2025-11-25, server stainlex 0.2.0
<- tools/list: 8 tools: lint, schema, spec, explain, diff, migrate, release_status, workspace_status
-> tools/call {"name":"lint","arguments":{}}
<- isError false, exit code 0
   { "schemaVersion": 8, "isFailing": false, "diagnostics": [ { "code": "Endpoint/NotConfigured", "severity": "note", "message": "get /internal/health is not bound to any method in the config, so no code is generated for it.", "location": { "spec": { "file": "openapi.yml", "line": 46, "column": 5, "jsonPointer": "/paths/~1internal~ [... 212 more characters]
-> tools/call {"name":"build","arguments":{}}
<- error -32602: build is not served with these flags; restart the server with --allow write.
-> tools/call {"name":"lint","arguments":{"fix":true}}
<- isError true, exit code 2
   error: lint does not take fix at --allow read; restart the server with --allow write. (mcpToolInputInvalid)
   git status: clean
   stdin closed: exit code 0; lines on stdout that are not JSON-RPC: 0; stderr: empty

# stainlex mcp --cwd <project> --allow write
<- initialize: protocol 2025-11-25, server stainlex 0.2.0
<- tools/list: 11 tools: build, lint, schema, spec, explain, init, diff, migrate, release_status, workspace_init, workspace_status
-> tools/call {"name":"migrate","arguments":{}}
<- isError false, exit code 0
   { "schemaVersion": 8, "inputs": { "configPath": "stainlex.yml", "workspaceFilePath": ".stainlex/workspace.json", "discoveryRule": "the workspace file's stainless_config", "projectName": null, "specPat [... 5082 more characters]
   git status: clean
-> tools/call {"name":"build","arguments":{}}
<- isError false, exit code 0
   { "schemaVersion": 8, "isFailing": false, "diagnostics": [ { "code": "Endpoint/NotConfigured", "severity": "note", "message": "get /internal/health is not bound to any method in the config, so no code is generated for it.", "location": { "spec": { "file": "openapi.yml", "line": 46, "column": 5, "jsonPointer": "/paths/~1internal~1health/get" }, "config": null, "surface": null }, "target": null, "fix": null } ], "writtenTargets": [ { "target": "typescript", "outputPath": "out/typescript", "fileCount": 69, "committedBranch": null } ], "failedTargets": [], "skipped": [], "applied": [], "error": null, "import": null, "existingConfig": null }
   git status: ?? out/
   <project>/out: typescript
-> tools/call {"name":"build","arguments":{"push":true}}
<- isError true, exit code 2
   error: build has no input named push; its inputs are target, skipTests, skipUnsupported, spec, config, failOn, verbose. (mcpToolInputInvalid)
-> tools/call {"name":"preview","arguments":{}}
<- error -32602: preview is not served with these flags; restart the server with --allow remote.
   stdin closed: exit code 0; lines on stdout that are not JSON-RPC: 0; stderr: empty

# stainlex mcp --cwd <project> --allow remote
<- initialize: protocol 2025-11-25, server stainlex 0.2.0
<- tools/list: 13 tools: build, lint, schema, spec, explain, init, diff, migrate, preview, adopt, release_status, workspace_init, workspace_status
-> tools/call {"name":"monitor_run","arguments":{}}
<- error -32602: monitor_run is not a stainlex tool; tools/list names the ones this server has.
-> tools/call {"name":"adopt","arguments":{"repo":"https://example.com/acme/sdk.git","push":true}}
<- isError true, exit code 2
   error: adopt has no input named push; its inputs are repo, frozenAt, configRepo, transformedSpec, botIdentity, resume, spec, allowRemoteRefs, config, failOn, verbose. (mcpToolInputInvalid)
   git status: ?? out/
   stdin closed: exit code 0; lines on stdout that are not JSON-RPC: 0; stderr: empty

# stainlex mcp --cwd <project> --allow read --toolsets all
<- initialize: protocol 2025-11-25, server stainlex 0.2.0
<- tools/list: 10 tools: lint, schema, spec, explain, diff, migrate, release_status, workspace_status, monitor_explain, monitor_schema
   stdin closed: exit code 0; lines on stdout that are not JSON-RPC: 0; stderr: empty

# stainlex mcp --cwd <project> --allow write --toolsets all
<- initialize: protocol 2025-11-25, server stainlex 0.2.0
<- tools/list: 19 tools: build, lint, schema, spec, explain, init, diff, migrate, release_status, conformance, workspace_init, workspace_status, monitor_init, monitor_import_runscope, monitor_generate, monitor_bundle, monitor_explain, monitor_schema, postman_generate
   stdin closed: exit code 0; lines on stdout that are not JSON-RPC: 0; stderr: empty

# stainlex mcp --cwd <project> --allow remote --toolsets all
<- initialize: protocol 2025-11-25, server stainlex 0.2.0
<- tools/list: 25 tools: build, lint, schema, spec, explain, init, diff, migrate, preview, adopt, release_status, conformance, workspace_init, workspace_status, monitor_init, monitor_import_runscope, monitor_generate, monitor_bundle, monitor_setup, monitor_explain, monitor_schema, monitor_dashboard, postman_setup, postman_generate, postman_push
-> tools/call {"name":"monitor_run","arguments":{}}
<- error -32602: monitor_run is not a stainlex tool; tools/list names the ones this server has.
-> tools/call {"name":"monitor_import_runscope","arguments":{"tokenEnv":"AWS_SECRET_ACCESS_KEY","files":[]}}
<- isError true, exit code 2
   error: monitor_import_runscope has no input named tokenEnv; its inputs are files, bucket, out, dryRun, spec, allowRemoteRefs, config, failOn, verbose. (mcpToolInputInvalid)
   stdin closed: exit code 0; lines on stdout that are not JSON-RPC: 0; stderr: empty

# stainlex mcp --cwd <project> --allow write
<- initialize: protocol 2025-11-25, server stainlex 0.2.0
-> tools/call {"name":"build","arguments":{}}
   the build is running: 1 child process(es): node.exe
-> notifications/cancelled for that call
-> tools/call {"name":"explain","arguments":{"subject":"Config/UndocumentedKey"}}
<- isError false, exit code 0
   { "schemaVersion": 8, "subject": "Config/UndocumentedKey", "kind": "diagnosticCode", "diagnostic": { "code": "Config/UndocumentedKey", "allowedSeverities": [ "warning", "error" ], "owner": "F2", "meaning": "A config key or `x-stainless-*` extension appears in no documented Stainless source" }, "configKey": null }
   answer to the cancelled call: none; its processes still running: 0; the server's children now: 0
   git status: clean
-> tools/call {"name":"build","arguments":{}}
<- isError false, exit code 0
   { "schemaVersion": 8, "isFailing": false, "diagnostics": [ { "code": "Endpoint/NotConfigured", "severity": "note", "message": "get /internal/health is not bound to any method in the config, so no code [... 444 more characters]
   stdin closed: exit code 0; lines on stdout that are not JSON-RPC: 0; stderr: empty
```

## 4. Not proven

| What | Why |
|---|---|
| No process is left on Linux when stdin closes during a build | The test failed in CI run 51865522671 because it looked for the build's process too soon. `a4160c26d` corrects the test; CI run 51880126903, the first with it, was cancelled before the end-to-end tests. Run 51886219890 had not finished when this page was written |
| macOS | No run on macOS exists |
| The install lines in Claude Code, VS Code and Cursor | No released version has `stainlex mcp`: npm's newest is 0.3.0, and the pages still pin 0.2.0 until the next release changes them. The lines were compared with the documentation of VS Code and Claude Code on 2026-12-26, not run, and Cursor's was not compared again |
| `npx skills add stainlexhq/stainlex` | It reads the public repository, whose default branch does not have the skill yet |
| `preview`, `adopt`, `monitor_setup` and the `postman` tools against the real network, through MCP | The tests stub, refuse or skip those requests. `adopt`'s document is validated outside MCP, in `cli-program.adopt.spec.ts` |
| The full `pnpm check` on Windows in one run | The machine was shared with other builds, so only the specs above ran |
| Every tool succeeds offline, as F47 first asked | It does not, by design: with an empty cache a tool that needs a toolchain fails with a diagnostic |

## 5. Open for the maintainer

- The sign-off of F47.
- The [names to confirm](m11-stainlex-mcp-names-to-confirm-v1.md), the public ones before the first release with `stainlex mcp`.
- The nine commands whose document has no result schema, on the same page.
