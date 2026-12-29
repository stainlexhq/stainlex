/**
 * The size of a piece of a large object: 8 MiB. S3 takes no part under 5 MiB but the last, and at most 10,000 of them
 * (https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html); Cloud Storage takes multiples of 256 KiB
 * (https://docs.cloud.google.com/storage/docs/performing-resumable-uploads; both retrieved 2026-12-29).
 */
export const uploadPieceBytes = 8 * 1024 * 1024;
