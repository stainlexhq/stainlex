#!/usr/bin/env bash
# Smoke test of the monitor image (task 1134). The release workflow's image job runs it before it pushes the image,
# and it can be run by hand. It is never part of `pnpm check`: that has no Docker.
#
#   docker/monitor/smoke-test.sh <image-reference>
#
# It asserts three things about the image:
#   1. a scripted check runs to exit code 0 with no network (`--network none`), so the pinned Deno and the cached
#      script libraries are in the image and the sandbox needs nothing from the network (R-18);
#   2. the container's user is not root (`id -u` is not 0);
#   3. the image is under 600 MB, by the `Size` of `docker image inspect` (not the containerd disk figure).
#
# -e: stop at the first failing command. -u: an unset variable is an error. pipefail: a pipeline fails when any of
# its commands does.
set -euo pipefail

# The image to test: a tag or a digest reference. Refuse to run without one.
image="${1:?usage: smoke-test.sh <image-reference>}"

# The directory of this script, so the smoke files are found wherever the script is run from.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# The checks that the smoke tests of all images share.
source "$here/../smoke-checks.sh"

require_image_reference "$image"

# The size limit in bytes: 600 MB, counting a megabyte as 10^6 bytes as `docker image inspect` does.
limit_bytes=600000000

# The loopback port the smoke server listens on. It must equal the port in smoke/monitors/scripted.monitor.yml.
port=18089

# The commands run inside the container. `--entrypoint sh` replaces the image's entrypoint (the daemon). The server
# starts in the background on loopback, and the shell waits (up to 50 tries, 0.1 s apart, 5 s in all) until it accepts
# a connection, so `monitor run` never races the server's start; it fails with a clear message if it never does. The
# shell prints the user id the container runs as, and `monitor run` runs
# the one check once, with no state file written outside /tmp, no Slack and no report file. `exec` is not used for
# the run, so the shell's exit status is the run's exit status.
inside='
node /smoke/server.mjs '"$port"' &
server=$!
ready=0
for _ in $(seq 1 50); do
  if node -e "require(\"node:net\").connect('"$port"', \"127.0.0.1\").on(\"connect\", () => process.exit(0)).on(\"error\", () => process.exit(1))"; then
    ready=1
    break
  fi
  sleep 0.1
done
if [ "$ready" -ne 1 ]; then
  echo "smoke server did not accept a connection on port '"$port"' within 5 s" >&2
  exit 1
fi
echo "uid=$(id -u)"
stainlex monitor run --dir /smoke/monitors --state /tmp/state.json --no-notify --no-report-file
status=$?
kill "$server"
exit "$status"
'

# Capture the output as well as show it, so a failure leaves the log in the job. `|| status=$?` keeps `set -e` from
# ending the script before the exit code is checked below.
status=0
output="$(docker run --rm --network none --entrypoint sh \
  --volume "$here/smoke:/smoke:ro" "$image" -c "$inside" 2>&1)" || status=$?
printf '%s\n' "$output"

# 1. The check ran to exit code 0.
if [ "$status" -ne 0 ]; then
  echo "smoke test failed: the scripted check exited with $status" >&2
  exit 1
fi

# 2. The user is not root. The uid line was printed by the container above.
uid="$(printf '%s\n' "$output" | sed -n 's/^uid=//p' | head -n 1)"
require_ordinary_user "$uid"

# 3. The image is under the limit.
size_bytes="$(require_size_under "$image" "$limit_bytes")"

echo "smoke test passed: exit 0, uid $uid, image $size_bytes bytes"
