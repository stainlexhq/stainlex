/** A block of IP addresses that no address a person typed may lead to (F50, design of the hub §H4.2). */
export interface IReservedAddressRange {
  /** The block, as the registry writes it: its first address and the length of its prefix. */
  block: string;
  /** The name that the registry gives it. */
  name: string;
}
