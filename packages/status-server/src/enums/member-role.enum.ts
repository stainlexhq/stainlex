/** What a person of the team may do (F50, design part 2 §9.3). Each role holds the ones before it. */
export enum MemberRole {
  /** Sees everything but subscriber addresses. */
  viewer = 'viewer',
  /** Also incidents, downtime, components and templates. */
  editor = 'editor',
  /** Also people, subscribers, keys, look and settings. */
  owner = 'owner',
}
