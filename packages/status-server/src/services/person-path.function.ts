/** @returns the address of a person's own screen, by `member.id`. */
export function toPersonPath(memberId: string): string {
  return `/people?${new URLSearchParams({ person: memberId }).toString()}`;
}
