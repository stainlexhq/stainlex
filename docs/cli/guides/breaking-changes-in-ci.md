---
title: Check an SDK for breaking changes in any CI
description: "Check in CI whether a change breaks the users of your generated SDK: the GitHub workflow stainlex writes, and a GitLab CI job that calls the same script."
order: 23
group: Release
---

# Check an SDK for breaking changes in any CI

A change breaks your users when code that compiled against your last SDK no longer compiles. Stainlex writes a script into each generated TypeScript, Python and Go SDK that finds out: it puts the public API tests of an older commit over the new SDK and compiles them, without running them.

**What was run for real.** Automated tests run the script on generated TypeScript, Python and Go SDKs, with no variable of GitHub set. The GitLab job below was not run on GitLab: it follows GitLab's documentation.

## Turn it on

Add this to `stainlex.yml` and build:

```yaml
codeflow:
  detect_breaking_changes: true
```

Each of the three SDKs gets two files:

- `scripts/detect-breaking-changes <commit>` does the check. It needs git, that commit and the SDK's own tools, and runs in any CI and on your machine.
- `.github/workflows/detect-breaking-changes.yml` runs it on GitHub, on each pull request into `main` or `next`. Commit it, and there is nothing else to set up.

## On GitLab

Add a job to the SDK's `.gitlab-ci.yml`. It installs the SDK's packages and calls the same script with the commit that the merge request starts from:

```yaml
detect-breaking-changes:
  image: node:24
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  variables:
    # The whole history, so that the commit the merge request starts from is there.
    GIT_DEPTH: 0
  script:
    - yarn install
    - bash ./scripts/detect-breaking-changes "$CI_MERGE_REQUEST_DIFF_BASE_SHA"
```

For another SDK, change the image and the install line:

| SDK | Needs | Install |
|---|---|---|
| TypeScript with pnpm | Node.js 24 | `npm install --global pnpm`, then `pnpm install` |
| Python on uv | uv | `uv sync`, with all extras |
| Python on Rye | Rye | `rye sync`, with all features |
| Go | Go, at the version in `go.mod` | none |

## When it fails

The job prints the compiler's errors, which name the test and what is missing. Bring the old name back, or release the break on purpose. In the repository with your spec, `stainlex diff --breaking` names each break, and an entry in `stainlex.yml` accepts one, with a reason that reaches the release notes:

```yaml
diagnostics:
  ignored:
    Breaking/SurfaceChanged:
      - { location: "typescript:Acme.Customer", reason: "Account is called Customer now" }
```

A longer or shorter default timeout does not fail the check, because your users' code still compiles. `stainlex diff`, the preview comment and the release pull request each have a line for it: `changed default client.timeoutMs: 60000 to 30000`.

## See also

- [`stainlex diff`](../commands/diff.md)
- [Release a CLI](release-a-cli.md)
