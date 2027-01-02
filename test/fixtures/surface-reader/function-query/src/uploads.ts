export function toFile(value: string | Blob, name?: string | null | undefined): Promise<File> {
  return Promise.resolve(new File([value], name ?? 'file'));
}
