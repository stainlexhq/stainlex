/** The files `status init` writes, relative to the folder it runs in (F50, design part 1 §0.1). */
export const statusInitFiles = {
  config: 'status.yml',
  compose: 'compose.yml',
  environment: '.env',
  pageCheck: 'monitors/status-page.monitor.yml',
} as const;

/** The user of the status page's image, `node`: a page's folder that belongs to someone else needs `user` in Compose. */
export const statusImageUserId = 1000;

/** Only the owner may read `.env`, since it holds a key. */
export const environmentFileMode = 0o600;

/** The addresses of a try on this machine: ports that few programs use, published to this machine only. */
export const localTryUrls = {
  page: 'http://localhost:8490',
  admin: 'http://localhost:8480',
} as const;

/**
 * Step 4 of the setup (design part 1 §0.1): starts the containers and prints the first sign-in link. A shell refuses the
 * line as it is, so nobody makes an owner with an address that is not theirs.
 */
export const statusStartCommand =
  'docker compose up -d --wait && docker compose exec status stainlex status sign-in-link --email <your address>';
