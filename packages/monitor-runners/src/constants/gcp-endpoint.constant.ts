/** Cloud Storage's JSON API origin (G17). */
export const gcsApiOrigin = 'https://storage.googleapis.com';

/** The metadata server's origin on Cloud Run (G18). */
export const gcpMetadataOrigin = 'http://metadata.google.internal';

/** The metadata server's path for the default service account's access token (G18). */
export const gcpTokenPath = '/computeMetadata/v1/instance/service-accounts/default/token';

/** The header the metadata server requires (G18). */
export const gcpMetadataFlavorHeader = 'Metadata-Flavor';

/** The value of {@link gcpMetadataFlavorHeader}. */
export const gcpMetadataFlavor = 'Google';

/** How long one call to Cloud Storage or the metadata server may take, in milliseconds. */
export const gcpRequestTimeoutMs = 30_000;

/**
 * How often one read of an object is begun, because the object was replaced between its two calls, before it is a
 * problem. Each read that fails so took a write of another run, and Cloud Storage takes about one a second of an object.
 */
export const gcsReadAttempts = 20;

/** How long before its expiry a token is replaced, in milliseconds, so a call never starts with a dying one. */
export const gcpTokenExpirySkewMs = 60_000;

/** The scheme of a Cloud Storage path. */
export const gcsPathScheme = 'gs://';

/** The generation `ifGenerationMatch` takes to write only when no live object of the name exists (G17). */
export const gcsAbsentGeneration = '0';
