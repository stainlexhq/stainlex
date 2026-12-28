/** A Docker image's name, as the OCI distribution specification writes it: no registry before it and no tag after it. */
export const dockerImageNamePattern =
  /^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*(?:[/][a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)*$/;

/** A registry's host, with or without a port. */
export const dockerRegistryPattern = /^[A-Za-z0-9.-]+(?::[0-9]+)?$/;

/**
 * An image name whose first part Docker reads as a registry: it has a dot, or is `localhost`, and something follows it
 * (https://docs.docker.com/reference/cli/docker/image/tag/).
 */
export const dockerRegistryPrefixPattern = /^(?:[^/]*[.:][^/]*|localhost)[/]/;
