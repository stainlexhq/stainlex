# @stainlex/cli

Stainlex is an open-source SDK generator with the full functionality of Stainless. `stainlex init` turns an
existing `stainless.yml` into `stainlex.yml` once, keeping every key, and `stainlex adopt` takes over existing
Stainless-generated SDK repositories with their custom code intact.

Source, docs and issues: <https://github.com/stainlexhq/stainlex>.

## Install

Stainlex needs Node 24.18 or later.

```sh
npm i -g @stainlex/cli
stainlex --help
```

Or run it without installing:

```sh
npx @stainlex/cli --help
```

The package ships an `npm-shrinkwrap.json`, so npm installs the exact dependency versions it was tested with.
pnpm and yarn ignore a shrinkwrap file and resolve the dependency ranges in `package.json` instead.

## Commands

| Command | What it does |
|---|---|
| `stainlex init` | Sets stainlex up: imports an existing Stainless, Fern, Speakeasy or Mintlify project, or guesses a first config from your spec. |
| `stainlex lint` | Checks your spec and config and reports diagnostics. |
| `stainlex build` | Builds every enabled target and runs its checks. |
| `stainlex migrate` | Previews the import `init` would run and reports how every key is handled; `--write` applies it. |
| `stainlex adopt` | Adopts an existing Stainless-generated SDK repository, keeping its custom code. |
| `stainlex postman` | Generates a Postman collection from your SDK and pushes it to Postman. |

Run `stainlex <command> --help` for each command's flags. The full documentation is at
<https://github.com/stainlexhq/stainlex>.

## Monitor quick start

`stainlex monitor` runs API checks against your SDK and its API. It replaces a Runscope setup.

```sh
stainlex monitor setup             # download the pinned Deno, so scripts run offline
stainlex monitor import runscope   # convert a Runscope export into check files
stainlex monitor generate          # generate checks from your spec
stainlex monitor run               # run the checks once
stainlex monitor init --target github   # write the workflow that runs them on a schedule
```

To run the checks as a service, use the image `ghcr.io/stainlexhq/stainlex-monitor` (linux/amd64 only).

## Postman quick start

`stainlex postman` writes a Postman collection shaped like your SDK and keeps your team's collection in Postman up to date.

```sh
stainlex postman setup      # install the pinned converter, once
stainlex postman generate   # write the collection and environment files, offline
stainlex postman push       # upload the collection, keeping your team's edits
```

Set `POSTMAN_API_KEY` and `POSTMAN_COLLECTION_UID` for `push`. To push from CI, see the
[Postman guide](https://github.com/stainlexhq/stainlex/blob/main/docs/cli/guides/postman.md).

## Verify a release

Every release is built by the `release.yml` workflow in GitHub Actions. Check what you download before you run it.

**The npm package.** In a project that has installed `@stainlex/cli`, check the registry signatures and the
provenance attestation:

```sh
npm audit signatures
```

**The monitor image.** It is signed keyless with cosign. Verify the signature of the release you pulled:

```sh
cosign verify ghcr.io/stainlexhq/stainlex-monitor:<version> \
  --certificate-identity "https://github.com/stainlexhq/stainlex/.github/workflows/release.yml@refs/tags/v<version>" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

**The release files.** Download `SHA256SUMS` and the files it lists from the GitHub Release, then check them:

```sh
sha256sum -c SHA256SUMS        # Linux
shasum -a 256 -c SHA256SUMS    # macOS
```

To report a vulnerability, see the [security policy](https://github.com/stainlexhq/stainlex/blob/main/SECURITY.md).

## Licence

Stainlex is licensed under the GNU Affero General Public License, version 3 or (at your option) any later
version: <https://github.com/stainlexhq/stainlex/blob/main/LICENSE>.

**Generated output is not covered by the AGPL.** Every file stainlex writes into an SDK, artefact or
repository it builds is yours to use under the licence your configuration names, or Apache-2.0 if it names
none. See <https://github.com/stainlexhq/stainlex/blob/main/LICENSE-EXCEPTION>.

## Privacy

Stainlex sends no telemetry. It makes no network call you did not ask for.
