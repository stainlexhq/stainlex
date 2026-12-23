/** Hears the registry `stainlex postman setup` is about to fetch from, so the CLI prints it first (design §2.5, P8). */
export interface IPostmanConverterSetupListener {
  /**
   * Called once, before `npm ci` starts.
   *
   * @param url - the registry, without its user name, password, query or fragment.
   */
  onFetch(url: string): void;
}
