// After login we may send people back to the page they came from.
// Only a path on our own site is allowed (it must start with one "/"), never another website.
export function safeNext(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\r\n]/.test(value)) return null;
  return value;
}
