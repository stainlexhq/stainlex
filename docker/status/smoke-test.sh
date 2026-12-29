#!/usr/bin/env bash
# Smoke-tests the status page image (F50, task 1773), the way a person sets it up on a laptop. The release workflow runs
# it on the image it built, before the push.
#
#   bash docker/status/smoke-test.sh <image-reference>
#
# It needs curl, Docker Compose 2.23.1 or newer, and the ports 8480 and 8490 of this machine. It writes the files with the
# image's own `status init --store ./page`, and starts the admin and the proxy of the `compose.yml` that it wrote. The
# monitor of that file is another image, with a smoke test of its own. Then it asserts:
#   1. the container gets healthy, and the link of `sign-in-link` signs its owner in;
#   2. a change in the admin gets onto the page;
#   3. after a kill and a new start the change is still in the admin and on the page;
#   4. on `docker compose stop` the server ends by itself (143), and is not killed after 10 seconds (137);
#   5. the image's own user is not root, and the image is under 600 MB.
set -euo pipefail

image="${1:?usage: smoke-test.sh <image-reference>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# The checks that the smoke tests of all images share.
source "$here/../smoke-checks.sh"

require_image_reference "$image"

# The two addresses of `status init --store ./page` (`localTryUrls` in @stainlex/status).
admin='http://localhost:8480'
page='http://localhost:8490'
component='Payments API'
limit_bytes=600000000
project="stainlex-status-smoke-$$"
folder="$(mktemp -d)"

fail() {
  echo "smoke test failed: $1" >&2
  exit 1
}

# Shows the log when something failed, and always removes what this test made.
finish() {
  local status=$?
  if [ -f compose.yml ]; then
    if [ "$status" -ne 0 ]; then
      docker compose --project-name "$project" logs >&2 || true
    fi
    docker compose --project-name "$project" down --volumes >&2 || true
  fi
  cd "$here"
  rm -rf "$folder"
  exit "$status"
}
trap finish EXIT
cd "$folder"

in_compose() {
  docker compose --project-name "$project" "$@"
}

in_status() {
  in_compose exec -T status "$@"
}

# Asks up to 100 times, 0.2 s apart, whether an address shows the component. More arguments go to curl.
wait_for_component() {
  local address="$1" answer
  shift
  for _ in $(seq 1 100); do
    answer="$(curl --silent --max-time 5 "$@" "$address" || true)"
    if [[ "$answer" == *"$component"* ]]; then
      return
    fi
    sleep 0.2
  done
  fail "$address does not show '$component'"
}

# The user of this machine owns the folder, so the image runs as that user, here and in the compose file.
user="$(id -u):$(id -g)"
docker run --rm --user "$user" --volume "$folder:/work" "$image" init --store ./page

# Compose reads this file with compose.yml: the image under test in place of the published one.
cat > compose.override.yml <<YAML
services:
  status:
    image: '$image'
    pull_policy: never
    user: '$user'
YAML

# 1. Start, and sign in with the link.
in_compose up --detach --wait status proxy
link="$(in_status stainlex status sign-in-link --email ada@example.com | tail -n 1)"
[[ "$link" == "$admin"/* ]] || fail "sign-in-link printed no address of the admin: '$link'"
cookie="$(curl --silent --show-error --request POST --header "Origin: $admin" --dump-header - --output /dev/null "$link" \
  | sed -nE 's/^set-cookie: (__Host-session=[^;]+).*/\1/Ip')"
[ -n "$cookie" ] || fail 'the link does not sign in'

# The set-up screen (task 1749) will make the page. Until it is there, the smoke test writes the row that it will write.
# When it is: replace this statement with a POST of its form, with the cookie from above.
in_status node --eval "
  const { DatabaseSync } = require('node:sqlite');
  const database = new DatabaseSync('/state/status.sqlite', { timeout: 5000 });
  database.exec(\"INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('acme', 'Acme', 'UTC', '{}', 'k')\");
  database.close();
"

# 2. Publish: send the form of the components screen as a browser does, with its hidden fields.
form="$(curl --silent --show-error --fail --header "Cookie: $cookie" "$admin/components")"
read_field() {
  sed -nE "s/.*name=\"$1\" value=\"([^\"]*)\".*/\1/p" <<<"$form" | head -n 1
}
status="$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
  --header "Cookie: $cookie" --header "Origin: $admin" \
  --data-urlencode "formToken=$(read_field formToken)" --data-urlencode "changeId=$(read_field changeId)" \
  --data-urlencode "seenRevision=$(read_field seenRevision)" --data-urlencode 'action=addComponent' \
  --data-urlencode "name=$component" "$admin/components")"
[ "$status" = '303' ] || fail "the admin answered $status to a new component"
wait_for_component "$page/"

# 3. Kill, start, still there. The session is in the database too.
in_compose kill status
in_compose up --detach --wait status proxy
wait_for_component "$admin/components" --header "Cookie: $cookie"
wait_for_component "$page/"

# 4. A clean stop.
container="$(in_compose ps --quiet status)"
in_compose stop status
exit_code="$(docker inspect --format '{{.State.ExitCode}}' "$container")"
[ "$exit_code" = '143' ] || fail "the server ended with $exit_code on SIGTERM, not with 143"

# 5. The user of the image, and its size.
uid="$(docker run --rm --entrypoint id "$image" -u)"
require_ordinary_user "$uid"
size_bytes="$(require_size_under "$image" "$limit_bytes")"

echo "smoke test passed: published, survived a kill, stopped with 143, uid $uid, image $size_bytes bytes"
