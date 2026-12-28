---
title: stainlex mcp, a guide for AI agents
---
# stainlex mcp: a guide for AI agents

`stainlex mcp` gives you the stainlex command line as MCP tools. This page says how to work with them. The
[command page](../cli/commands/mcp.md) has the install lines for each client, the list of tools and the exit codes.

If you have a shell, you can run the commands yourself, and everything below still applies to their `--format json`
output. The server adds an access limit your user sets, and results that are already parsed.

## 1. Know what you may do

Your user picks two flags when they install the server. You cannot change them from inside a session.

- `--allow` is `read` by default. `write` adds the tools and inputs that write files. `remote` adds the ones that use
  the network.
- `--toolsets` is `get-started,build-and-release,migrate` by default. `test`, `monitor` and `postman` are the others, and
  `all` turns on every one.

A tool that is not served answers with error `-32602`, and an input that is not served answers with an error result. Both
messages name the flag that would serve it. Ask your user to restart the server with that flag. Do not look for a way
around it.

## 2. Read a result

- The first text block is the command's `--format json` document. `structuredContent` is the same document, parsed.
- `isError` is true whenever the command exited with anything but 0. **The document is still there.** For `lint`, exit
  code 1 means it found something, and `diagnostics` says what and where.
- `_meta["stainlex/exitCode"]` is the exit code. [Exit codes](../cli/exit-codes.md) says what each one means.
- A document over 40,000 characters is in a file. The result gives its path and top-level keys. Read the part you need
  while the server runs: the file goes when it ends.

## 3. Work in this order

1. Call `workspace_status` to see which config, specs and targets stainlex picks up.
2. Call `lint`. Each diagnostic has a `code`, a `message` and a `location`.
3. Call `explain` with a code you do not know, or with a config key before you write it.
4. Edit the config, then call `lint` again until it is clean.
5. Call `diff` with a base revision to see what the change does to the SDK's public surface.
6. With `--allow write`, call `build` to write the SDKs.

To move a project from Stainless, Fern, Speakeasy or Mintlify, call `migrate` first. It shows every file the import would
move, write or remove, and changes nothing. With `--allow write`, `init` then does the import. **It moves and removes files**, so
make sure your user has committed their work: it refuses when git could not restore a file. The result holds the commands
that undo it. Tell your user what moved, and give them those commands.

## 4. Know the limits

- Calls run one at a time. Several at once are answered in order.
- Every tool runs in the directory the server was started for. In a repository with several projects, pass `config` or
  `spec` in the call.
- Below `--allow remote`, `build`, `diff` and `conformance` use only toolchains that are already cached. If one is missing,
  the result says so. Your user can run the command once in a terminal to fill the cache.
- No tool pushes to a git remote, integrates a build into your SDK repository or watches files. `adopt` works in a
  scratch clone, and your user runs `stainlex adopt --push` to publish it.
- No tool runs a check file. You can write monitors, bundle them and explain a report, but your user runs
  `stainlex monitor run` in a terminal or in CI, because a check file can send any environment variable to any address.
- `postman_push` and `monitor_import_runscope` read the vendor's own variable, `POSTMAN_API_KEY` or `RUNSCOPE_ACCESS_TOKEN`,
  and call the vendor's default address. For another variable or address, such as Postman's EU one, ask your user to run
  the command.
- If the server stops, start it again. It keeps nothing between sessions.
