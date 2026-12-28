// The files are large, so their types are given where they are read, and not worked out from their content.
declare module '*.json' {
  const content: unknown;
  export default content;
}

declare module '*.md' {
  const content: string;
  export default content;
}
