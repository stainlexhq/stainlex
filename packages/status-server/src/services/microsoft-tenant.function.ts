/** How Microsoft writes the id of a tenant. `common`, `organizations`, `consumers` and a domain's name are none. */
const tenantIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** The tenant that every personal Microsoft account is in: `consumers` by its id. */
const personalAccountsTenantId = '9188040d-6c67-4c5b-b112-36a304b66dad';

/**
 * Tells whether an id names the tenant of one organisation (F50, design part 2 §9.2).
 *
 * @param tenantId - the tenant as `status.yml` or an issuer address has it.
 * @returns `false` for every name that lets in more than one organisation, or anybody with a personal account.
 */
export function isOneOrganisationTenant(tenantId: string): boolean {
  return tenantIdPattern.test(tenantId) && tenantId.toLowerCase() !== personalAccountsTenantId;
}
