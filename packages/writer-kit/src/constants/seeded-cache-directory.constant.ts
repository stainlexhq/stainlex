/**
 * The seeded caches' folder under a stainlex source checkout's root (`.cache/uv-python`,
 * `.cache/wheelhouse`, `.cache/gomod`). The Python and Go conformance drivers read their offline
 * environment from it, and its presence is how they tell a checkout from the installed package, which
 * never carries it (M18 task 1355, ruling Q4).
 */
export const seededCacheDirectoryName = '.cache';
