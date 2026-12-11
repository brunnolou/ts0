// Also loaded as guest source by the reads module. Frame each string by
// length so different request inputs cannot collide, even with delimiters.
function summaryKey(
  id: string,
  focus: string,
  files?: readonly string[],
  input?: string
): string {
  const parts = [id, focus, input ?? "", ...(files ?? [])]
  return parts.map((part) => part.length + ":" + part).join("")
}

export { summaryKey }
