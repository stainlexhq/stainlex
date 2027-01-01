---
title: Release a CLI
description: "Set up the two repositories of a Go SDK and its generated CLI, so each release of the SDK raises the CLI, and each release of the CLI builds and uploads its programs."
order: 13
group: Release
---

# Release a CLI

A generated CLI is a Go program in its own repository, on top of the generated Go SDK. Each repository has its own releases:

```text
Go SDK repository                          CLI repository
merge the release pull request
  tag v1.3.0 and its GitHub release
  commit "fix(deps): bump ..." ──────────▶ next
                                             the release pull request opens
                                           merge it
                                             tag v0.2.1 and its GitHub release
                                             GoReleaser builds and uploads the programs
```

Nothing in the CLI's repository can stop a release of the Go SDK. If the CLI cannot be raised, the SDK is released, and the run says what to do next.

These steps were tested on local repositories and a local module proxy. They were not run on GitHub.

## Before you start

- A generated Go SDK in its own repository, with its release workflow.
- A token that can write to both repositories: `contents: write` and `pull-requests: write`. A personal access token works. A GitHub App works too, with a step in the workflows that makes its token. The workflow's own `GITHUB_TOKEN` does not, because it starts no other workflow and cannot write to a second repository.

## Step 1: name the repository in your config

```yaml
targets:
  cli:
    production_repo: acme/acme-cli
```

A release needs `production_repo`, even though a build works without it. It also gives the CLI's Go module path, so remove `options.go_module_path_override` from `targets.cli` when `stainlex init` guessed one. Two more keys are optional:

- `publish.homebrew` pushes a cask to your tap. It needs the secret `HOMEBREW_TAP_GITHUB_TOKEN`.
- `publish.macos` signs and notarises the macOS programs. It needs the secrets `MACOS_SIGN_P12`, `MACOS_SIGN_PASSWORD`, `MACOS_NOTARY_KEY`, `MACOS_NOTARY_KEY_ID` and `MACOS_NOTARY_ISSUER_ID`. Set it when you set `publish.homebrew`: macOS blocks a downloaded program that is not signed.

The secrets go in the CLI's repository.

## Step 2: write the CLI

Create the CLI's repository on GitHub, **empty**. The first build starts its history, and a build refuses a repository that has a commit of its own.

Clone it to the CLI's output path in `.stainlex/workspace.json`, and leave its branch, since stainlex does not write to a branch that is checked out:

```sh
$ git clone https://github.com/acme/acme-cli sdks/cli
$ git -C sdks/cli switch --orphan setup
$ stainlex build --target go --target cli --integrate --push
```

The Go SDK's output path must be a clone of its repository, with its branch left in the same way. The CLI is checked against the Go SDK in that repository, so one run builds both.

The build pushes two branches, `generated` and `main`. Until the Go SDK has a release that the CLI requires, the CLI's own checks fail, because Go cannot fetch the SDK. That is expected.

## Step 3: add the release config

Commit `release-please-config.json` to `main`, with `git -C sdks/cli switch main` first. Stainlex does not write this file.

```json
{
  "$schema": "https://raw.githubusercontent.com/googleapis/release-please/main/schemas/config.json",
  "packages": { ".": {} },
  "include-v-in-tag": true,
  "include-component-in-tag": false,
  "versioning": "prerelease",
  "prerelease": true,
  "bump-minor-pre-major": true,
  "bump-patch-for-minor-pre-major": false,
  "pull-request-header": "Automated Release PR",
  "pull-request-title-pattern": "release: ${version}",
  "changelog-sections": [
    { "type": "feat", "section": "Features" },
    { "type": "fix", "section": "Bug Fixes" }
  ],
  "release-type": "go",
  "extra-files": []
}
```

A release changes the version in `pkg/cmd/version.go` by itself. `extra-files` is for other files that hold the version: each needs the comment `x-release-please-version` on the line with the version.

Then create the `next` branch from `main` and push it. The release pull request goes from `next` to `main`.

If you protect `next`, let the token push to it.

Before the next `stainlex build --integrate`, leave the branch again, with `git -C sdks/cli switch --detach`.

## Step 4: copy the two release workflows

The action has them in its [`workflows/` folder](https://github.com/stainlexhq/stainlex/tree/action-v0/workflows). Save each one as `.github/workflows/stainlex-release.yml`. Commit it to `main`, then merge `main` into `next`, because GitHub reads the file from the branch that starts the run.

| Repository | File to copy |
|---|---|
| CLI | `stainlex-release.yml` |
| Go SDK | `stainlex-release-go-cli.yml`, in place of `stainlex-release-go.yml` |

Fill in what the top of each file asks for, and store the token as the secret `STAINLEX_RELEASE_TOKEN` in both repositories.

**A private Go SDK.** Go must read it without the public module proxy. In both repositories, set `GOPRIVATE` to the SDK's module path and give git a token that can read the SDK's repository. In the Go SDK's workflow, do it in the job that runs the release action. In the CLI's, do it in `ci.yml` and `publish-release.yml`.

**A GitHub environment.** If you set `release_environment`, the CLI's `publish-release.yml` runs in that environment, on a tag. Its deployment rules must allow the tags `v*`. A rule that allows only `main` refuses the job.

To see what is still missing, run the check in a checkout of the CLI's `next` branch:

```sh
$ bash ./bin/check-release-environment
```

It checks `release-please-config.json`, the `next` branch, `production_repo` and the secrets. Your machine does not have the secrets, so it lists them as missing. On GitHub, the **Release Doctor** workflow runs the same check with them, on each release pull request.

## Step 5: release

1. Merge the release pull request of the Go SDK. Its run tags the SDK, then commits the new version to `next` in the CLI's repository.
2. The CLI's release pull request opens. Merge it.
3. The tag starts `publish-release.yml`, which builds the programs and uploads them to the CLI's GitHub release.

From then on, every release of the Go SDK raises the CLI by a patch version.

### If the Go SDK is already released

A new CLI requires a first version of the SDK that you never released, and only the next SDK release raises it. To release the CLI now, raise it by hand, on `next` in the CLI's repository:

```sh
$ go mod edit -require=<Go SDK module>@<released version>
$ go mod tidy
$ git commit -m "fix(deps): require the released Go SDK" go.mod go.sum
```

Do the same when you set `go_sdk_version`, or when you rebuild the CLI for a new major version of the SDK.

## If something fails

Each step checks what is there first, so it is safe to run a job again. It does only what is missing.

| What you see | What to do |
|---|---|
| `Release/CliNotBumped`: Go cannot load the new version | A new tag can take 30 minutes to reach the public module proxy. Run the job again later. For a private SDK, set `GOPRIVATE` as in step 4. |
| `Release/CliNotBumped`: the CLI does not build | The code on `next` is for another version of the SDK. Merge the newest build of the CLI, then run the job again. |
| `Release/CliNotBumped`: git cannot push | The token needs `contents: write` on the CLI's repository, and a rule on `next` must let it push. |
| `Release/CliNotBumped`: the release is a prerelease | A stable CLI does not take a prerelease of the SDK. To take it, raise the CLI by hand as above. |
| `Release/CliNotInstallable` | The CLI requires a version of the SDK with no hash in `go.sum`, or `go.mod` replaces a module. Raise the CLI by hand as above, or run `./scripts/unlink`. |
| `The cli target is built on the go target, which this run does not build` | Build both in one run: add `--target go`. |
| `publish-release.yml` fails | Fix the cause and run the job again, or start the workflow by hand and choose the version's tag. It replaces files that are already on the release. |

## Version 2 of the CLI

Go wants `/v2` at the end of the module path from version 2 on. The release pull request adds it to `go.mod`, the imports and the README. `build --integrate` keeps it.

A plain `build` does not know the CLI's version, so it writes no `/v2`. If you copy its output into the repository by hand, set the path yourself:

```yaml
targets:
  cli:
    options:
      go_module_path_override: github.com/acme/acme-cli/v2
```

Stainlex does not look for breaking changes in a CLI. To release a version 2, edit the title of the release pull request to `release: 2.0.0`.
