---
title: Preview and build SDKs in GitHub Actions
description: "Set up the stainlex GitHub Action: a comment on each pull request that shows what it does to your SDKs, builds on every push, and release pull requests in the SDK repositories."
order: 23
group: Release
---

# Preview and build SDKs in GitHub Actions

The stainlex GitHub Action runs `stainlex` in your own CI. It needs no account and no hosted service. Five workflows use it. Copy the ones you want:

| File | Goes into | What it does |
|---|---|---|
| `stainlex-preview.yml` and `stainlex-preview-comment.yml` | the repository with your spec and `stainlex.yml` | On a pull request, builds the SDKs before and after it. One comment shows the new and changed methods, what breaks, and packages to install. |
| `stainlex-push.yml` | the same repository | On a push to `main`, builds the SDKs and commits them to the `generated` and `next` branches of their repositories. |
| `stainlex-spec-sync.yml` | the same repository | Every hour, fetches your spec from a URL and opens a pull request when it changed. |
| `stainlex-release.yml` | each SDK repository | Keeps a release pull request open, and tags the release when you merge it. |

These workflows were tested step by step on local repositories with a stand-in for GitHub's API. They were not run on GitHub.

## Get the files

They are in the folder [`workflows/` of the action](https://github.com/stainlexhq/stainlex/tree/action-v0/workflows). Put your copies in `.github/workflows/`. Each file says at its top what you have to fill in: the repository of your SDK, for example, or the name of a secret.

- Preview: nothing. It runs without secrets, so it also works for pull requests from forks.
- Push: your SDK's repository, its output path, and the secret `STAINLEX_SDK_TOKEN`, a token that may write the contents of that repository.
- Release: the repository with your config, and the secret `STAINLEX_RELEASE_TOKEN`. A Python or Go SDK takes `stainlex-release-python.yml` or `stainlex-release-go.yml`, and a Go SDK with a generated CLI takes `stainlex-release-go-cli.yml`. See [Release a CLI](release-a-cli.md).

Each SDK repository also needs a `release-please-config.json` on its release branch. Stainlex does not write it. Copy the one in [Release a CLI](release-a-cli.md#step-3-add-the-release-config), and set `release-type` to `node` for TypeScript, `python` or `go`.

A release changes the version in the package manifest and in the file your SDK reports its version from: `src/version.ts` in TypeScript, `src/<package>/_version.py` in Python, `internal/version.go` in Go. You do not have to list them under `extra-files`. The line with the version must keep its comment `x-release-please-version`. An older TypeScript SDK gets that comment with its next `stainlex build --integrate`.

For GitLab CI, the folder `gitlab/` beside it has one template with the preview and the build.

## Which version runs

A file names the version of the action it came with, such as `stainlexhq/stainlex/preview@action-v0.7.0`. That version never changes. To move to a new one, change the version in the file, or copy the file again.

`@action-v0` is always the newest version. Use it if you want each release without doing anything, and accept that a workflow can then behave differently from one day to the next.

## Move from the Stainless action

Replace only the `uses:` line. `stainless-api/upload-openapi-spec-action/preview@v1` becomes `stainlexhq/stainlex/preview@action-v0`, and `build` and `merge` in the same way. The inputs keep their names. An input that only Stainless's service needed is ignored, and the run says so.

The comment on the pull request comes from `stainlex-preview-comment.yml`, which has the right to write it. Add that file too.

## Try a change on a config branch

With `branch: preview/my-change`, the `build` action builds your SDKs on branches of their own, and `next` stays as it is. By default it pushes nothing. Set `push_config_branch: true` to push them, so that you can add code there and a later run can merge it:

```yaml
- uses: stainlexhq/stainlex/build@action-v0
  with:
    branch: preview/my-change
    push_config_branch: true
```

In each SDK repository it then pushes `codegen/preview/my-change`, `integrated/preview/my-change` and `preview/my-change`. It never forces a push. It refuses the release branch, the default branch, and a branch that somebody else made. The `merge` action takes the same name as `merge_branch`, and copies your code from that branch to `next`.

The checkout of each SDK repository needs a token that may write its contents. Do not let that token bypass your branch protection.

## When a run fails

- **`No commit '...'`**: the checkout does not hold the commit that stainlex compares with. Set `fetch-depth: 0` in the checkout step of a preview, and at least `2` for a push.
- **`is not a git repository`**, or a message about `production_repo`: the SDK repository is not checked out at the target's `output_path`. Compare `path` in the workflow with `output_path` in `.stainlex/workspace.json`.
- **uv, Go or npm is missing**: keep the setup steps of the files for the languages you build.
