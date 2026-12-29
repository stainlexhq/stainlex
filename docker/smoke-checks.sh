# What the smoke tests of all images check alike. A smoke test sources this file; it is not a script of its own.

# Refuses a reference that starts with `-`, which docker would read as an option.
#   $1  the image reference
require_image_reference() {
  local image="$1"
  case "$image" in
    -*)
      echo "smoke test failed: '$image' is not an image reference (it starts with '-')" >&2
      exit 1
      ;;
  esac
}

# Fails unless a user id is that of an ordinary user.
#   $1  the user id the container runs as; empty when it is not known
require_ordinary_user() {
  local uid="$1"
  if [ -z "$uid" ] || [ "$uid" = "0" ]; then
    echo "smoke test failed: the container runs as uid '${uid:-unknown}', not a non-root user" >&2
    exit 1
  fi
}

# Fails when an image is too big, and else prints its size in bytes, by the `Size` of `docker image inspect` (not the
# containerd disk figure).
#   $1  the image reference
#   $2  the limit in bytes, counting a megabyte as 10^6 bytes as `docker image inspect` does
require_size_under() {
  local image="$1" limit_bytes="$2" size_bytes
  size_bytes="$(docker image inspect --format '{{.Size}}' "$image")"
  if [ "$size_bytes" -ge "$limit_bytes" ]; then
    echo "smoke test failed: the image is $size_bytes bytes, over the $limit_bytes limit" >&2
    exit 1
  fi
  echo "$size_bytes"
}
